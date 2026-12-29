"""Lost & found item reporting and private image upload routes (aligned with live Supabase DB)."""

from datetime import date, datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, UploadFile, status

from app.core.exceptions import AppError, ForbiddenError
from app.core.logging import get_logger
from app.core.security import get_current_user, hash_verification_answer
from app.database.models import ItemStatus, Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.items import (
    ExtractedItemAttributes,
    FoundItemCreate,
    FoundItemResponse,
    ImageUploadResponse,
    LostItemCreate,
    LostItemResponse,
    MyItemsResponse,
    SuggestedQuestion,
    SuggestQuestionsRequest,
    SuggestQuestionsResponse,
)
from app.services.gemma_service import (
    analyze_item_image_with_gemma,
    suggest_verification_questions_with_gemma,
)
from app.services.image_service import (
    create_signed_image_url,
    upload_item_image,
    validate_image_upload,
)

logger = get_logger(__name__)
router = APIRouter(prefix="/items", tags=["Items"])


def _require_college_id(user: dict) -> str:
    college_id = user.get("college_id")
    if not college_id:
        raise ForbiddenError("Your account must be associated with a college to report items.")
    return str(college_id)


def _validate_image_ownership(image_path: str | None, college_id: str, user_id: str) -> None:
    if not image_path:
        return
    expected_prefix = f"{college_id}/{user_id}/"
    if ".." in image_path or not image_path.startswith(expected_prefix):
        raise ForbiddenError("Invalid image path for your account.")


def _to_date(val) -> date | None:
    if val is None:
        return None
    if isinstance(val, date) and not isinstance(val, datetime):
        return val
    if isinstance(val, str) and len(val) >= 10:
        try:
            return date.fromisoformat(val[:10])
        except ValueError:
            return None
    return None


def _date_to_iso_ts(d: date | None) -> str | None:
    if not d:
        return None
    return datetime(d.year, d.month, d.day, tzinfo=timezone.utc).isoformat()


def _map_found_item(row: dict) -> FoundItemResponse:
    found_date = _to_date(row.get("found_at")) or _to_date(row.get("created_at")) or date.today()
    return FoundItemResponse(
        id=row["id"],
        college_id=row["college_id"],
        finder_id=row["finder_id"],
        title=row["title"],
        description=row.get("description"),
        category=row.get("category") or "unknown",
        color=row.get("color"),
        brand=row.get("brand"),
        material=None,
        shape=None,
        found_location=row.get("campus_location") or "",
        found_date=found_date,
        found_time_approx=None,
        contact_preference=row.get("contact_preference") or "in_app_only",
        image_path=row.get("image_path"),
        image_url=create_signed_image_url(row.get("image_path")),
        status=row.get("status") or "open",
        estimated_value_tier="high" if row.get("is_high_value") else "standard",
        ai_analyzed=bool(row.get("ai_analysis_completed", False)),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _map_lost_item(row: dict) -> LostItemResponse:
    return LostItemResponse(
        id=row["id"],
        college_id=row["college_id"],
        owner_id=row["reporter_id"],
        title=row["title"],
        description=row.get("description"),
        category=row.get("category") or "unknown",
        color=row.get("color"),
        brand=row.get("brand"),
        distinctive_features=row.get("distinctive_features"),
        last_known_location=row.get("last_known_location") or "",
        lost_date=_to_date(row.get("lost_at")),
        lost_time_approx=None,
        image_path=row.get("reference_image_path"),
        image_url=create_signed_image_url(row.get("reference_image_path")),
        status=row.get("status") or "open",
        estimated_value_tier="high" if row.get("is_high_value") else "standard",
        ai_analyzed=False,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _persist_ai_features(
    college_id: str,
    item_kind: str,
    item_id: str,
    features: ExtractedItemAttributes,
) -> None:
    admin_client = get_supabase_admin_client()
    row = {
        "college_id": college_id,
        "item_type": item_kind,
        "lost_item_id": item_id if item_kind == "lost" else None,
        "found_item_id": item_id if item_kind == "found" else None,
        "model_name": features.model_name,
        "category": features.category.strip().lower(),
        "sub_category": "unknown",
        "primary_colors": [c.strip().lower() for c in features.colors if c.strip()],
        "brand": features.brand.strip() if features.brand else "unknown",
        "shape": features.shape.strip() if features.shape else "unknown",
        "material": features.material.strip() if features.material else "unknown",
        "readable_text": (
            None if features.visible_text.lower() == "unknown" else features.visible_text.strip()
        ),
        "distinguishing_marks": [m.strip() for m in features.distinguishing_marks if m.strip()],
        "raw_ai_output": features.raw_attributes,
        "confidence_notes": (
            f"confidence={features.confidence}" if features.confidence is not None else None
        ),
        "user_corrected": True,
    }
    admin_client.table(Tables.ITEM_FEATURES).insert(row).execute()


@router.post(
    "/upload-image",
    response_model=ImageUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_item_photo(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
) -> ImageUploadResponse:
    college_id = _require_college_id(current_user)
    user_id = str(current_user["id"])

    data, content_type, extension = await validate_image_upload(file)
    object_path = upload_item_image(
        data=data,
        content_type=content_type,
        extension=extension,
        college_id=college_id,
        user_id=user_id,
    )
    return ImageUploadResponse(
        image_path=object_path,
        signed_url=create_signed_image_url(object_path),
        content_type=content_type,
        size_bytes=len(data),
    )


@router.post(
    "/analyze-image",
    response_model=ExtractedItemAttributes,
    status_code=status.HTTP_200_OK,
)
async def analyze_item_photo(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
) -> ExtractedItemAttributes:
    _require_college_id(current_user)
    data, content_type, _extension = await validate_image_upload(file)
    return analyze_item_image_with_gemma(data, content_type)


@router.post(
    "/suggest-questions",
    response_model=SuggestQuestionsResponse,
    status_code=status.HTTP_200_OK,
)
async def suggest_item_questions(
    payload: SuggestQuestionsRequest,
    current_user: dict = Depends(get_current_user),
) -> SuggestQuestionsResponse:
    """Use Google Gemma 4 to propose human-reviewable ownership verification questions."""
    _require_college_id(current_user)
    model_name, questions = suggest_verification_questions_with_gemma(
        title=payload.title,
        category=payload.category,
        private_notes=payload.private_notes,
        public_description=payload.public_description,
    )
    return SuggestQuestionsResponse(
        model_name=model_name,
        questions=[SuggestedQuestion(**q) for q in questions],
    )


@router.post(
    "/found",
    response_model=FoundItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def report_found_item(
    payload: FoundItemCreate,
    current_user: dict = Depends(get_current_user),
) -> FoundItemResponse:
    college_id = _require_college_id(current_user)
    user_id = str(current_user["id"])
    _validate_image_ownership(payload.image_path, college_id, user_id)

    admin_client = get_supabase_admin_client()
    is_high_value = payload.is_high_value or payload.estimated_value_tier == "high"

    found_row = {
        "college_id": college_id,
        "finder_id": user_id,
        "title": payload.title.strip(),
        "category": payload.category.strip().lower(),
        "color": payload.color.strip() if payload.color else "unknown",
        "brand": payload.brand.strip() if payload.brand else "unknown",
        "description": payload.description.strip() if payload.description else None,
        "campus_location": payload.found_location.strip(),
        "found_at": _date_to_iso_ts(payload.found_date),
        "contact_preference": payload.contact_preference,
        "is_high_value": is_high_value,
        "image_path": payload.image_path,
        "status": ItemStatus.OPEN.value,
        "ai_analysis_completed": payload.ai_features is not None,
    }

    resp = admin_client.table(Tables.FOUND_ITEMS).insert(found_row).execute()
    if not resp.data:
        raise AppError(
            "Failed to create found item report.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    created = resp.data[0]
    found_item_id = str(created["id"])

    if payload.ai_features is not None:
        _persist_ai_features(college_id, "found", found_item_id, payload.ai_features)

    # Store each verification Q&A in private_verification_secrets + verification_questions
    if payload.verification_questions:
        for idx, q in enumerate(payload.verification_questions, start=1):
            answer_hash, answer_salt = hash_verification_answer(q.answer)
            secret_resp = (
                admin_client.table(Tables.ITEM_PRIVATE_DETAILS)
                .insert(
                    {
                        "college_id": college_id,
                        "found_item_id": found_item_id,
                        "prompt_label": q.prompt.strip(),
                        "answer_hash": answer_hash,
                        "answer_salt": answer_salt,
                        "comparison_mode": "normalized_exact",
                        "is_required": True,
                    }
                )
                .execute()
            )
            secret_id = secret_resp.data[0]["id"] if secret_resp.data else None
            if secret_id:
                admin_client.table(Tables.VERIFICATION_QUESTIONS).insert(
                    {
                        "college_id": college_id,
                        "found_item_id": found_item_id,
                        "secret_ref_id": secret_id,
                        "question_text": q.prompt.strip(),
                        "sort_order": idx,
                    }
                ).execute()
    elif payload.private_notes:
        # Store freeform private note as a hashed non-empty reference if provided alone
        note_hash, note_salt = hash_verification_answer(payload.private_notes)
        admin_client.table(Tables.ITEM_PRIVATE_DETAILS).insert(
            {
                "college_id": college_id,
                "found_item_id": found_item_id,
                "prompt_label": "Private identifying note (admin review)",
                "answer_hash": note_hash,
                "answer_salt": note_salt,
                "comparison_mode": "admin_review",
                "is_required": False,
            }
        ).execute()

    return _map_found_item(created)


@router.get("/found", response_model=list[FoundItemResponse])
async def list_found_items(
    category: Optional[str] = Query(default=None, max_length=60),
    item_status: Optional[str] = Query(default=None, alias="status", max_length=40),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
) -> list[FoundItemResponse]:
    admin_client = get_supabase_admin_client()
    query = admin_client.table(Tables.FOUND_ITEMS).select("*").order("created_at", desc=True)

    if current_user.get("role") != UserRole.SUPER_ADMIN.value:
        query = query.eq("college_id", _require_college_id(current_user))
    if category:
        query = query.eq("category", category.strip().lower())
    if item_status:
        query = query.eq("status", item_status.strip().lower())

    resp = query.limit(limit).execute()
    return [_map_found_item(row) for row in (resp.data or [])]


@router.get("/found/{item_id}", response_model=FoundItemResponse)
async def get_found_item(
    item_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> FoundItemResponse:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("*")
        .eq("id", str(item_id))
        .maybe_single()
        .execute()
    )
    item = resp.data if resp else None
    if not item:
        raise AppError("Found item not found.", status_code=status.HTTP_404_NOT_FOUND)
    if (
        current_user.get("role") != UserRole.SUPER_ADMIN.value
        and str(item["college_id"]) != _require_college_id(current_user)
    ):
        raise ForbiddenError("Cross-college access is not allowed.")
    return _map_found_item(item)


@router.post(
    "/lost",
    response_model=LostItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def report_lost_item(
    payload: LostItemCreate,
    current_user: dict = Depends(get_current_user),
) -> LostItemResponse:
    college_id = _require_college_id(current_user)
    user_id = str(current_user["id"])
    _validate_image_ownership(payload.image_path, college_id, user_id)

    admin_client = get_supabase_admin_client()
    lost_row = {
        "college_id": college_id,
        "reporter_id": user_id,
        "title": payload.title.strip(),
        "category": payload.category.strip().lower(),
        "color": payload.color.strip() if payload.color else "unknown",
        "brand": payload.brand.strip() if payload.brand else "unknown",
        "distinctive_features": (
            payload.distinctive_features.strip() if payload.distinctive_features else None
        ),
        "description": payload.description.strip() if payload.description else None,
        "last_known_location": payload.last_known_location.strip(),
        "lost_at": _date_to_iso_ts(payload.lost_date),
        "is_high_value": payload.estimated_value_tier == "high",
        "reference_image_path": payload.image_path,
        "status": ItemStatus.OPEN.value,
    }

    resp = admin_client.table(Tables.LOST_ITEMS).insert(lost_row).execute()
    if not resp.data:
        raise AppError(
            "Failed to create lost item report.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    created = resp.data[0]
    if payload.ai_features is not None:
        _persist_ai_features(college_id, "lost", str(created["id"]), payload.ai_features)
    return _map_lost_item(created)


@router.get("/lost", response_model=list[LostItemResponse])
async def list_lost_items(
    category: Optional[str] = Query(default=None, max_length=60),
    item_status: Optional[str] = Query(default=None, alias="status", max_length=40),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
) -> list[LostItemResponse]:
    admin_client = get_supabase_admin_client()
    query = admin_client.table(Tables.LOST_ITEMS).select("*").order("created_at", desc=True)

    if current_user.get("role") != UserRole.SUPER_ADMIN.value:
        query = query.eq("college_id", _require_college_id(current_user))
    if category:
        query = query.eq("category", category.strip().lower())
    if item_status:
        query = query.eq("status", item_status.strip().lower())

    resp = query.limit(limit).execute()
    return [_map_lost_item(row) for row in (resp.data or [])]


@router.get("/mine", response_model=MyItemsResponse)
async def list_my_items(
    current_user: dict = Depends(get_current_user),
) -> MyItemsResponse:
    user_id = str(current_user["id"])
    admin_client = get_supabase_admin_client()

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("*")
        .eq("finder_id", user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    lost_resp = (
        admin_client.table(Tables.LOST_ITEMS)
        .select("*")
        .eq("reporter_id", user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return MyItemsResponse(
        found_items=[_map_found_item(r) for r in (found_resp.data or [])],
        lost_items=[_map_lost_item(r) for r in (lost_resp.data or [])],
    )
