"""Lost/found attribute, location, temporal, and vector matching service (Phase 4).

Compares items strictly within the SAME college_id.
Similarity scores suggest candidates only and are never proof of ownership.
"""

import json
import math
import re
from datetime import date
from typing import Any, Optional

from app.core.logging import get_logger
from app.database.models import ItemStatus, Tables
from app.database.supabase import get_supabase_admin_client

logger = get_logger(__name__)

_STOPWORDS = {
    "a", "an", "the", "and", "or", "with", "near", "in", "on", "at", "of",
    "to", "for", "my", "is", "it", "was", "found", "lost", "item", "unknown",
}

MIN_OVERALL_SCORE = 0.22


def _tokenize(text: str | None) -> set[str]:
    if not text:
        return set()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    return {tok for tok in cleaned.split() if len(tok) > 1 and tok not in _STOPWORDS}


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def _cosine_similarity(vec_a: list[float], vec_b: list[float]) -> Optional[float]:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return None
    dot = sum(x * y for x, y in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(x * x for x in vec_a))
    norm_b = math.sqrt(sum(y * y for y in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return None
    return max(0.0, min(1.0, (dot / (norm_a * norm_b) + 1.0) / 2.0))


def _parse_embedding(raw: Any) -> Optional[list[float]]:
    if isinstance(raw, list):
        try:
            return [float(x) for x in raw]
        except (TypeError, ValueError):
            return None
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [float(x) for x in parsed]
        except Exception:
            return None
    return None


def _parse_date(val: Any) -> Optional[date]:
    if isinstance(val, date):
        return val
    if isinstance(val, str) and val:
        try:
            return date.fromisoformat(val[:10])
        except ValueError:
            return None
    return None


def compute_pair_match(
    lost_item: dict,
    found_item: dict,
    lost_features: Optional[dict] = None,
    found_features: Optional[dict] = None,
    lost_embedding: Optional[list[float]] = None,
    found_embedding: Optional[list[float]] = None,
) -> dict[str, Any]:
    """Compute explainable similarity scores between one lost and one found item."""
    reasons: list[str] = []

    # 1. Category
    lost_cat = (lost_item.get("category") or "unknown").strip().lower()
    found_cat = (found_item.get("category") or "unknown").strip().lower()
    if lost_cat != "unknown" and found_cat != "unknown" and lost_cat == found_cat:
        cat_score = 1.0
        reasons.append(f"Matching category: {lost_cat.replace('_', ' ')}")
    elif lost_cat == "unknown" or found_cat == "unknown":
        cat_score = 0.25
    else:
        cat_score = 0.0

    # 2. Color
    lost_colors = _tokenize(lost_item.get("color"))
    if lost_features:
        for c in lost_features.get("colors") or []:
            lost_colors |= _tokenize(str(c))

    found_colors = _tokenize(found_item.get("color"))
    if found_features:
        for c in found_features.get("colors") or []:
            found_colors |= _tokenize(str(c))

    color_overlap = lost_colors & found_colors
    color_score = _jaccard(lost_colors, found_colors)
    if color_overlap:
        reasons.append(f"Shared color(s): {', '.join(sorted(color_overlap))}")

    # 3. Brand
    lost_brand = (lost_item.get("brand") or "").strip().lower()
    found_brand = (found_item.get("brand") or "").strip().lower()
    if lost_brand and found_brand and lost_brand != "unknown" and found_brand != "unknown":
        if lost_brand == found_brand:
            brand_score = 1.0
            reasons.append(f"Same brand: {lost_item.get('brand')}")
        else:
            brand_score = 0.0
    else:
        brand_score = 0.0

    # 4. Distinctive features & descriptive tokens
    lost_tokens = (
        _tokenize(lost_item.get("title"))
        | _tokenize(lost_item.get("description"))
        | _tokenize(lost_item.get("distinctive_features"))
    )
    if lost_features:
        for m in lost_features.get("distinguishing_marks") or []:
            lost_tokens |= _tokenize(str(m))
        lost_tokens |= _tokenize(lost_features.get("material"))
        lost_tokens |= _tokenize(lost_features.get("shape"))

    found_tokens = (
        _tokenize(found_item.get("title"))
        | _tokenize(found_item.get("description"))
        | _tokenize(found_item.get("material"))
        | _tokenize(found_item.get("shape"))
    )
    if found_features:
        for m in found_features.get("distinguishing_marks") or []:
            found_tokens |= _tokenize(str(m))
        found_tokens |= _tokenize(found_features.get("visible_text"))

    feature_overlap = lost_tokens & found_tokens
    feature_score = _jaccard(lost_tokens, found_tokens)
    if feature_overlap:
        sample = sorted(feature_overlap)[:5]
        reasons.append(f"Matching description keywords: {', '.join(sample)}")

    attribute_score = round(
        min(1.0, 0.35 * cat_score + 0.25 * color_score + 0.20 * brand_score + 0.20 * feature_score),
        4,
    )

    # 5. Location similarity
    lost_loc = _tokenize(lost_item.get("last_known_location"))
    found_loc = _tokenize(found_item.get("found_location"))
    loc_overlap = lost_loc & found_loc
    location_score = round(_jaccard(lost_loc, found_loc), 4)
    if loc_overlap:
        reasons.append(f"Similar campus area: {', '.join(sorted(loc_overlap)[:4])}")

    # 6. Temporal proximity
    lost_date = _parse_date(lost_item.get("lost_date"))
    found_date = _parse_date(found_item.get("found_date"))
    if lost_date and found_date:
        delta_days = (found_date - lost_date).days
        if 0 <= delta_days <= 3:
            temporal_score = 1.0
            reasons.append(f"Found within {delta_days} day(s) of being reported lost")
        elif 4 <= delta_days <= 10:
            temporal_score = 0.7
            reasons.append(f"Found {delta_days} days after being reported lost")
        elif 11 <= delta_days <= 30:
            temporal_score = 0.4
        elif -2 <= delta_days < 0:
            temporal_score = 0.6
        else:
            temporal_score = 0.1
    else:
        temporal_score = 0.35  # Neutral when lost date is unknown

    # 7. Optional visual similarity from pgvector embeddings
    visual_score = _cosine_similarity(lost_embedding or [], found_embedding or [])
    if visual_score is not None:
        if visual_score >= 0.75:
            reasons.append("High visual similarity between uploaded photos")
        elif visual_score >= 0.55:
            reasons.append("Moderate visual similarity between uploaded photos")
        overall = 0.45 * attribute_score + 0.30 * visual_score + 0.15 * location_score + 0.10 * temporal_score
    else:
        overall = 0.65 * attribute_score + 0.20 * location_score + 0.15 * temporal_score

    overall_score = round(max(0.0, min(1.0, overall)), 4)

    if not reasons:
        reasons.append("Low keyword overlap — review manually before discarding.")

    return {
        "attribute_score": attribute_score,
        "visual_score": round(visual_score, 4) if visual_score is not None else None,
        "location_score": location_score,
        "temporal_score": round(temporal_score, 4),
        "overall_score": overall_score,
        "explanation": reasons,
    }


def _fetch_features_map(college_id: str, item_kind: str, item_ids: list[str]) -> dict[str, dict]:
    if not item_ids:
        return {}
    admin_client = get_supabase_admin_client()
    fk_col = "lost_item_id" if item_kind == "lost" else "found_item_id"
    resp = (
        admin_client.table(Tables.ITEM_FEATURES)
        .select("*")
        .eq("college_id", college_id)
        .eq("item_kind", item_kind)
        .in_(fk_col, item_ids)
        .execute()
    )
    return {str(row[fk_col]): row for row in (resp.data or []) if row.get(fk_col)}


def _fetch_embeddings_map(
    college_id: str, item_kind: str, item_ids: list[str]
) -> dict[str, list[float]]:
    if not item_ids:
        return {}
    admin_client = get_supabase_admin_client()
    fk_col = "lost_item_id" if item_kind == "lost" else "found_item_id"
    resp = (
        admin_client.table(Tables.ITEM_EMBEDDINGS)
        .select(f"{fk_col}, embedding")
        .eq("college_id", college_id)
        .eq("item_kind", item_kind)
        .in_(fk_col, item_ids)
        .execute()
    )
    result: dict[str, list[float]] = {}
    for row in resp.data or []:
        parsed = _parse_embedding(row.get("embedding"))
        if parsed and row.get(fk_col):
            result[str(row[fk_col])] = parsed
    return result


def run_matching_for_lost_item(lost_item: dict) -> tuple[int, list[dict]]:
    """Compare one lost item against open found items in the SAME college."""
    college_id = str(lost_item["college_id"])
    lost_id = str(lost_item["id"])
    admin_client = get_supabase_admin_client()

    candidates_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("*")
        .eq("college_id", college_id)
        .in_("status", [ItemStatus.OPEN.value, ItemStatus.MATCHED.value])
        .order("created_at", desc=True)
        .limit(100)
        .execute()
    )
    found_items = candidates_resp.data or []
    if not found_items:
        return 0, []

    found_ids = [str(f["id"]) for f in found_items]
    lost_feat_map = _fetch_features_map(college_id, "lost", [lost_id])
    found_feat_map = _fetch_features_map(college_id, "found", found_ids)
    lost_emb_map = _fetch_embeddings_map(college_id, "lost", [lost_id])
    found_emb_map = _fetch_embeddings_map(college_id, "found", found_ids)

    upsert_rows: list[dict] = []
    for found in found_items:
        found_id = str(found["id"])
        scores = compute_pair_match(
            lost_item=lost_item,
            found_item=found,
            lost_features=lost_feat_map.get(lost_id),
            found_features=found_feat_map.get(found_id),
            lost_embedding=lost_emb_map.get(lost_id),
            found_embedding=found_emb_map.get(found_id),
        )
        if scores["overall_score"] >= MIN_OVERALL_SCORE:
            upsert_rows.append(
                {
                    "college_id": college_id,
                    "lost_item_id": lost_id,
                    "found_item_id": found_id,
                    **scores,
                }
            )

    upsert_rows.sort(key=lambda r: r["overall_score"], reverse=True)
    saved: list[dict] = []
    if upsert_rows:
        resp = (
            admin_client.table(Tables.MATCHES)
            .upsert(upsert_rows, on_conflict="lost_item_id,found_item_id")
            .execute()
        )
        saved = resp.data or upsert_rows
        saved.sort(key=lambda r: float(r.get("overall_score", 0)), reverse=True)

    return len(found_items), saved


def run_matching_for_found_item(found_item: dict) -> tuple[int, list[dict]]:
    """Compare one found item against open lost items in the SAME college."""
    college_id = str(found_item["college_id"])
    found_id = str(found_item["id"])
    admin_client = get_supabase_admin_client()

    candidates_resp = (
        admin_client.table(Tables.LOST_ITEMS)
        .select("*")
        .eq("college_id", college_id)
        .in_("status", [ItemStatus.OPEN.value, ItemStatus.MATCHED.value])
        .order("created_at", desc=True)
        .limit(100)
        .execute()
    )
    lost_items = candidates_resp.data or []
    if not lost_items:
        return 0, []

    lost_ids = [str(l["id"]) for l in lost_items]
    found_feat_map = _fetch_features_map(college_id, "found", [found_id])
    lost_feat_map = _fetch_features_map(college_id, "lost", lost_ids)
    found_emb_map = _fetch_embeddings_map(college_id, "found", [found_id])
    lost_emb_map = _fetch_embeddings_map(college_id, "lost", lost_ids)

    upsert_rows: list[dict] = []
    for lost in lost_items:
        lost_id = str(lost["id"])
        scores = compute_pair_match(
            lost_item=lost,
            found_item=found,
            lost_features=lost_feat_map.get(lost_id),
            found_features=found_feat_map.get(found_id),
            lost_embedding=lost_emb_map.get(lost_id),
            found_embedding=found_emb_map.get(found_id),
        )
        if scores["overall_score"] >= MIN_OVERALL_SCORE:
            upsert_rows.append(
                {
                    "college_id": college_id,
                    "lost_item_id": lost_id,
                    "found_item_id": found_id,
                    **scores,
                }
            )

    upsert_rows.sort(key=lambda r: r["overall_score"], reverse=True)
    saved: list[dict] = []
    if upsert_rows:
        resp = (
            admin_client.table(Tables.MATCHES)
            .upsert(upsert_rows, on_conflict="lost_item_id,found_item_id")
            .execute()
        )
        saved = resp.data or upsert_rows
        saved.sort(key=lambda r: float(r.get("overall_score", 0)), reverse=True)

    return len(lost_items), saved
