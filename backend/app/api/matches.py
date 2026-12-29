"""Candidate matching API routes (aligned with live Supabase DB)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.exceptions import AppError, ForbiddenError
from app.core.security import get_current_user
from app.database.models import Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.matches import (
    MatchCandidateResponse,
    MatchItemSummary,
    MatchStatusUpdate,
    RunMatchingResponse,
)
from app.services.image_service import create_signed_image_urls_batch
from app.services.matching_service import (
    run_matching_for_found_item,
    run_matching_for_lost_item,
)

router = APIRouter(prefix="/matches", tags=["Matches"])


def _to_date(val) -> date | None:
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, str) and len(val) >= 10:
        try:
            return date.fromisoformat(val[:10])
        except ValueError:
            return None
    return None


def _to_lost_summary(item: dict | None, signed_urls: dict[str, str]) -> MatchItemSummary | None:
    if not item:
        return None
    img_path = item.get("reference_image_path")
    return MatchItemSummary(
        id=item["id"],
        title=item["title"],
        category=item.get("category") or "unknown",
        color=item.get("color"),
        brand=item.get("brand"),
        location=item.get("last_known_location") or "",
        item_date=_to_date(item.get("lost_at")),
        status=item.get("status") or "open",
        image_url=signed_urls.get(img_path) if img_path else None,
    )


def _to_found_summary(item: dict | None, signed_urls: dict[str, str]) -> MatchItemSummary | None:
    if not item:
        return None
    img_path = item.get("image_path")
    return MatchItemSummary(
        id=item["id"],
        title=item["title"],
        category=item.get("category") or "unknown",
        color=item.get("color"),
        brand=item.get("brand"),
        location=item.get("campus_location") or "",
        item_date=_to_date(item.get("found_at")),
        status=item.get("status") or "open",
        image_url=signed_urls.get(img_path) if img_path else None,
    )


def _hydrate_matches(rows: list[dict]) -> list[MatchCandidateResponse]:
    if not rows:
        return []
    admin_client = get_supabase_admin_client()
    lost_ids = list({str(r["lost_item_id"]) for r in rows})
    found_ids = list({str(r["found_item_id"]) for r in rows})

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_lost = (
            pool.submit(
                lambda: admin_client.table(Tables.LOST_ITEMS).select("*").in_("id", lost_ids).execute().data or []
            )
            if lost_ids
            else None
        )
        f_found = (
            pool.submit(
                lambda: admin_client.table(Tables.FOUND_ITEMS).select("*").in_("id", found_ids).execute().data or []
            )
            if found_ids
            else None
        )
        lost_rows = f_lost.result() if f_lost else []
        found_rows = f_found.result() if f_found else []

    lost_map = {str(x["id"]): x for x in lost_rows}
    found_map = {str(x["id"]): x for x in found_rows}
    signed_urls = create_signed_image_urls_batch(
        [x.get("reference_image_path") for x in lost_rows]
        + [x.get("image_path") for x in found_rows]
    )

    hydrated: list[MatchCandidateResponse] = []
    for r in rows:
        ctx = float(r.get("context_score", 0))
        expl = r.get("explanation")
        if isinstance(expl, list):
            expl_list = [str(e) for e in expl]
        elif isinstance(expl, dict):
            expl_list = [f"{k}: {v}" for k, v in expl.items()]
        else:
            expl_list = []

        hydrated.append(
            MatchCandidateResponse(
                id=r["id"],
                college_id=r["college_id"],
                lost_item_id=r["lost_item_id"],
                found_item_id=r["found_item_id"],
                attribute_score=float(r.get("attribute_score", 0)),
                visual_score=(
                    float(r["visual_score"]) if r.get("visual_score") is not None else None
                ),
                location_score=ctx,
                temporal_score=ctx,
                overall_score=float(r.get("overall_score", 0)),
                explanation=expl_list,
                status=r.get("status", "suggested"),
                lost_item=_to_lost_summary(lost_map.get(str(r["lost_item_id"])), signed_urls),
                found_item=_to_found_summary(found_map.get(str(r["found_item_id"])), signed_urls),
                created_at=r.get("created_at"),
            )
        )
    return hydrated


def _authorize_item_access(user: dict, owner_field_value: str, college_id: str) -> None:
    role = user.get("role")
    if role == UserRole.SUPER_ADMIN.value:
        return
    if str(user.get("college_id")) != str(college_id):
        raise ForbiddenError("Cross-college access is not allowed.")
    if role == UserRole.COLLEGE_ADMIN.value:
        return
    if str(user.get("id")) != str(owner_field_value):
        raise ForbiddenError("You can only run matching for your own reported items.")


@router.post("/run-for-lost/{lost_item_id}", response_model=RunMatchingResponse)
async def match_for_lost_item(
    lost_item_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> RunMatchingResponse:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.LOST_ITEMS)
        .select("*")
        .eq("id", str(lost_item_id))
        .maybe_single()
        .execute()
    )
    lost_item = resp.data if resp else None
    if not lost_item:
        raise AppError("Lost item not found.", status_code=status.HTTP_404_NOT_FOUND)

    _authorize_item_access(current_user, lost_item["reporter_id"], lost_item["college_id"])
    evaluated, saved = run_matching_for_lost_item(lost_item)
    return RunMatchingResponse(
        item_id=lost_item_id,
        item_kind="lost",
        candidates_evaluated=evaluated,
        matches_saved=len(saved),
        matches=_hydrate_matches(saved),
    )


@router.post("/run-for-found/{found_item_id}", response_model=RunMatchingResponse)
async def match_for_found_item(
    found_item_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> RunMatchingResponse:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("*")
        .eq("id", str(found_item_id))
        .maybe_single()
        .execute()
    )
    found_item = resp.data if resp else None
    if not found_item:
        raise AppError("Found item not found.", status_code=status.HTTP_404_NOT_FOUND)

    _authorize_item_access(current_user, found_item["finder_id"], found_item["college_id"])
    evaluated, saved = run_matching_for_found_item(found_item)
    return RunMatchingResponse(
        item_id=found_item_id,
        item_kind="found",
        candidates_evaluated=evaluated,
        matches_saved=len(saved),
        matches=_hydrate_matches(saved),
    )


@router.get("/my", response_model=list[MatchCandidateResponse])
async def list_my_matches(
    current_user: dict = Depends(get_current_user),
) -> list[MatchCandidateResponse]:
    user_id = str(current_user["id"])
    college_id = str(current_user.get("college_id") or "")
    admin_client = get_supabase_admin_client()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_lost = pool.submit(
            lambda: admin_client.table(Tables.LOST_ITEMS).select("id").eq("reporter_id", user_id).execute().data or []
        )
        f_found = pool.submit(
            lambda: admin_client.table(Tables.FOUND_ITEMS).select("id").eq("finder_id", user_id).execute().data or []
        )
        lost_ids = [str(x["id"]) for x in f_lost.result()]
        found_ids = [str(x["id"]) for x in f_found.result()]

    match_map: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = []
        if lost_ids:
            futures.append(
                pool.submit(
                    lambda: admin_client.table(Tables.MATCHES)
                    .select("*")
                    .eq("college_id", college_id)
                    .in_("lost_item_id", lost_ids)
                    .neq("status", "dismissed")
                    .neq("status", "rejected")
                    .execute()
                    .data
                    or []
                )
            )
        if found_ids:
            futures.append(
                pool.submit(
                    lambda: admin_client.table(Tables.MATCHES)
                    .select("*")
                    .eq("college_id", college_id)
                    .in_("found_item_id", found_ids)
                    .neq("status", "dismissed")
                    .neq("status", "rejected")
                    .execute()
                    .data
                    or []
                )
            )
        for fut in futures:
            for row in fut.result():
                match_map[str(row["id"])] = row

    sorted_rows = sorted(
        match_map.values(), key=lambda x: float(x.get("overall_score", 0)), reverse=True
    )
    return _hydrate_matches(sorted_rows[:50])


@router.patch("/{match_id}/status")
async def update_match_status(
    match_id: UUID,
    new_status: MatchStatusUpdate,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.MATCHES)
        .select("id, college_id, lost_item_id, found_item_id")
        .eq("id", str(match_id))
        .maybe_single()
        .execute()
    )
    match_row = resp.data if resp else None
    if not match_row:
        raise AppError("Match not found.", status_code=status.HTTP_404_NOT_FOUND)

    role = current_user.get("role")
    if role != UserRole.SUPER_ADMIN.value:
        if str(match_row["college_id"]) != str(current_user.get("college_id")):
            raise ForbiddenError("Cross-college access is not allowed.")
        if role != UserRole.COLLEGE_ADMIN.value:
            lost = (
                admin_client.table(Tables.LOST_ITEMS)
                .select("reporter_id")
                .eq("id", match_row["lost_item_id"])
                .maybe_single()
                .execute()
            )
            found = (
                admin_client.table(Tables.FOUND_ITEMS)
                .select("finder_id")
                .eq("id", match_row["found_item_id"])
                .maybe_single()
                .execute()
            )
            uid = str(current_user["id"])
            is_owner = lost and lost.data and str(lost.data["reporter_id"]) == uid
            is_finder = found and found.data and str(found.data["finder_id"]) == uid
            if not (is_owner or is_finder):
                raise ForbiddenError("You do not have access to this match.")

    admin_client.table(Tables.MATCHES).update({"status": new_status}).eq(
        "id", str(match_id)
    ).execute()
    return {"id": str(match_id), "status": new_status}
