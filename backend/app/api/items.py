"""Lost & found item reporting and private image upload routes (Phase 2)."""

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
)
from app.services.gemma_service import analyze_item_image_with_gemma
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
    """Prevent users from attaching storage paths belonging to other users or colleges."""
    if not image_path:
        return
    expected_prefix = f"{college_id}/{user_id}/"
    if ".." in image_path or not image_path.startswith(expected_prefix):
        raise ForbiddenError("Invalid image path for your account.")


def _attach_signed_url(row: dict) -> dict:
    item = dict(row)
    item["image_url"] = create_signed_image_url(item.get("image_path"))
    return item


def _persist_ai_features(
    college_id: str,
    item_kind: str,
    item_id: str,
    features: ExtractedItemAttributes,
) -> None:
    """Persist Gemma 4 extracted (and user-verified) attributes in item_features."""
    admin_client = get_supabase_admin_client()
    row = {
        "college_id": college_id,
        "item_kind": item_kind,
        "lost_item_id": item_id if item_kind == "lost" else None,
        "found_item_id": item_id if item_kind == "found" else None,
        "model_name": features.model_name,
        "category": features.category.strip().lower(),
        "colors": [c.strip().lower() for c in features.colors if c.strip()],
        "brand": None if features.brand.lower() == "unknown" else features.brand.strip(),
        "shape": None if features.shape.lower() == "unknown" else features.shape.strip(),
        "material": None if features.material.lower() == "unknown" else features.material.strip(),
        "visible_text": (
            None if features.visible_text.lower() == "unknown" else features.visible_text.strip()
        ),
        "distinguishing_marks": [m.strip() for m in features.distinguishing_marks if m.strip()],
        "raw_attributes": features.raw_attributes,
        "confidence": features.confidence,
        "verified_by_user": True,
    }
    admin_client.table(Tables.ITEM_FEATURES).insert(row).execute()


@router.post(
    "/analyze-image",
    response_model=ExtractedItemAttributes,
    status_code=status.HTTP_200_OK,
)
async def analyze_item_photo(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
) -> ExtractedItemAttributes:
    """Analyze an uploaded item photograph using Google Gemma 4 (backend only)."""
    _require_college_id(current_user)
    data, content_type, _extension = await validate_image_upload(file)
    return analyze_item_image_with_gemma(data, content_type)


@router.post(
    "/upload-image",
    response_model=ImageUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_item_photo(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
) -> ImageUploadResponse:
    """Validate and upload an item photo to private Supabase Storage."""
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
    signed_url = create_signed_image_url(object_path)
    return ImageUploadResponse(
        image_path=object_path,
        signed_url=signed_url,
        content_type=content_type,
        size_bytes=len(data),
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
    """Create a found-item report and store private details/hashes separately."""
    college_id = _require_college_id(current_user)
    user_id = str(current_user["id"])
    _validate_image_ownership(payload.image_path, college_id, user_id)

    admin_client = get_supabase_admin_client()

    found_row = {
        "college_id": college_id,
        "finder_id": user_id,
        "title": payload.title.strip(),
        "category": payload.category.strip().lower(),
        "color": payload.color.strip() if payload.color else None,
        "brand": payload.brand.strip() if payload.brand else None,
        "material": payload.material.strip() if payload.material else None,
        "shape": payload.shape.strip() if payload.shape else None,
        "description": payload.description.strip() if payload.description else None,
        "found_location": payload.found_location.strip(),
        "found_date": payload.found_date.isoformat(),
        "found_time_approx": (
            payload.found_time_approx.strip() if payload.found_time_approx else None
        ),
        "contact_preference": payload.contact_preference,
        "estimated_value_tier": payload.estimated_value_tier,
        "image_path": payload.image_path,
        "status": ItemStatus.OPEN.value,
        "ai_analyzed": payload.ai_features is not None,
    }

    resp = admin_client.table(Tables.FOUND_ITEMS).insert(found_row).execute()
    if not resp.data:
        raise AppError(
            "Failed to create found item report.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    created = resp.data[0]
    found_item_id = created["id"]

    if payload.ai_features is not None:
        _persist_ai_features(
            college_id=college_id,
            item_kind="found",
            item_id=found_item_id,
            features=payload.ai_features,
        )

    # Store private identifying details in the restricted separate table
    is_high_value = payload.is_high_value or payload.estimated_value_tier == "high"
    if payload.private_notes or is_high_value:
        admin_client.table(Tables.ITEM_PRIVATE_DETAILS).insert(
            {
                "college_id": college_id,
                "found_item_id": found_item_id,
                "private_notes": payload.private_notes.strip() if payload.private_notes else None,
                "is_high_value": is_high_value,
                "requires_manual_review": is_high_value,
            }
        ).execute()

    # Hash and store any verification questions (never store plaintext answers)
    if payload.verification_questions:
        question_rows = []
        for idx, q in enumerate(payload.verification_questions, start=1):
            answer_hash, answer_salt = hash_verification_answer(q.answer)
            question_rows.append(
                {
                    "college_id": college_id,
                    "found_item_id": found_item_id,
                    "prompt": q.prompt.strip(),
                    "answer_hash": answer_hash,
                    "answer_salt": answer_salt,
                    "question_order": idx,
                }
            )
        admin_client.table(Tables.VERIFICATION_QUESTIONS).insert(question_rows).execute()

    return FoundItemResponse(**_attach_signed_url(created))


@router.get("/found", response_model=list[FoundItemResponse])
async def list_found_items(
    category: Optional[str] = Query(default=None, max_length=60),
    item_status: Optional[str] = Query(default=None, alias="status", max_length=40),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
) -> list[FoundItemResponse]:
    """List found items scoped strictly to the user's college."""
    admin_client = get_supabase_admin_client()
    query = admin_client.table(Tables.FOUND_ITEMS).select("*").order("created_at", desc=True)

    if current_user.get("role") != UserRole.SUPER_ADMIN.value:
        query = query.eq("college_id", _require_college_id(current_user))
    if category:
        query = query.eq("category", category.strip().lower())
    if item_status:
        query = query.eq("status", item_status.strip().lower())

    resp = query.limit(limit).execute()
    return [FoundItemResponse(**_attach_signed_url(row)) for row in (resp.data or [])]


@router.get("/found/{item_id}", response_model=FoundItemResponse)
async def get_found_item(
    item_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> FoundItemResponse:
    """Get a single found item within the user's college (no private details returned)."""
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

    return FoundItemResponse(**_attach_signed_url(item))


@router.post(
    "/lost",
    response_model=LostItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def report_lost_item(
    payload: LostItemCreate,
    current_user: dict = Depends(get_current_user),
) -> LostItemResponse:
    """Create a lost-item report (reference photograph is optional)."""
    college_id = _require_college_id(current_user)
    user_id = str(current_user["id"])
    _validate_image_ownership(payload.image_path, college_id, user_id)

    admin_client = get_supabase_admin_client()
    lost_row = {
        "college_id": college_id,
        "owner_id": user_id,
        "title": payload.title.strip(),
        "category": payload.category.strip().lower(),
        "color": payload.color.strip() if payload.color else None,
        "brand": payload.brand.strip() if payload.brand else None,
        "distinctive_features": (
            payload.distinctive_features.strip() if payload.distinctive_features else None
        ),
        "description": payload.description.strip() if payload.description else None,
        "last_known_location": payload.last_known_location.strip(),
        "lost_date": payload.lost_date.isoformat() if payload.lost_date else None,
        "lost_time_approx": payload.lost_time_approx.strip() if payload.lost_time_approx else None,
        "estimated_value_tier": payload.estimated_value_tier,
        "image_path": payload.image_path,
        "status": ItemStatus.OPEN.value,
        "ai_analyzed": payload.ai_features is not None,
    }

    resp = admin_client.table(Tables.LOST_ITEMS).insert(lost_row).execute()
    if not resp.data:
        raise AppError(
            "Failed to create lost item report.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    created = resp.data[0]
    if payload.ai_features is not None:
        _persist_ai_features(
            college_id=college_id,
            item_kind="lost",
            item_id=created["id"],
            features=payload.ai_features,
        )
    return LostItemResponse(**_attach_signed_url(created))


@router.get("/lost", response_model=list[LostItemResponse])
async def list_lost_items(
    category: Optional[str] = Query(default=None, max_length=60),
    item_status: Optional[str] = Query(default=None, alias="status", max_length=40),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: dict = Depends(get_current_user),
) -> list[LostItemResponse]:
    """List lost items scoped strictly to the user's college."""
    admin_client = get_supabase_admin_client()
    query = admin_client.table(Tables.LOST_ITEMS).select("*").order("created_at", desc=True)

    if current_user.get("role") != UserRole.SUPER_ADMIN.value:
        query = query.eq("college_id", _require_college_id(current_user))
    if category:
        query = query.eq("category", category.strip().lower())
    if item_status:
        query = query.eq("status", item_status.strip().lower())

    resp = query.limit(limit).execute()
    return [LostItemResponse(**_attach_signed_url(row)) for row in (resp.data or [])]


@router.get("/mine", response_model=MyItemsResponse)
async def list_my_items(
    current_user: dict = Depends(get_current_user),
) -> MyItemsResponse:
    """List the authenticated user's own found and lost reports."""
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
        .eq("owner_id", user_id)
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )

    return MyItemsResponse(
        found_items=[FoundItemResponse(**_attach_signed_url(r)) for r in (found_resp.data or [])],
        lost_items=[LostItemResponse(**_attach_signed_url(r)) for r in (lost_resp.data or [])],
    )
