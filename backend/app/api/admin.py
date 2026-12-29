"""College Administrator and Platform Super Administrator routes (aligned with live Supabase DB)."""

from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.exceptions import AppError, ForbiddenError
from app.core.logging import get_logger
from app.core.security import require_roles
from app.database.models import ClaimStatus, ItemStatus, Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.admin import (
    AdminOverviewStats,
    AuditLogResponse,
    ClaimDecisionRequest,
    ClaimReviewItem,
    CollegeAdminResponse,
    CollegeCreateRequest,
)
from app.services.notification_service import create_notification

logger = get_logger(__name__)
router = APIRouter(prefix="/admin", tags=["Administration"])

require_any_admin = require_roles(UserRole.COLLEGE_ADMIN.value, UserRole.SUPER_ADMIN.value)
require_super_admin = require_roles(UserRole.SUPER_ADMIN.value)


def _write_audit_log(
    actor_id: str,
    college_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    details: dict | None = None,
) -> None:
    try:
        admin_client = get_supabase_admin_client()
        admin_client.table(Tables.AUDIT_LOGS).insert(
            {
                "college_id": college_id,
                "actor_id": actor_id,
                "action": action,
                "target_table": entity_type,
                "target_id": entity_id,
                "details": details or {},
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to write audit log: %s", exc)


def _count_rows(table: str, college_id: str | None = None, extra_eq: dict | None = None) -> int:
    admin_client = get_supabase_admin_client()
    query = admin_client.table(table).select("id", count="exact")
    if college_id:
        query = query.eq("college_id", college_id)
    if extra_eq:
        for k, v in extra_eq.items():
            query = query.eq(k, v)
    resp = query.limit(1).execute()
    return int(resp.count or 0)


@router.get("/overview", response_model=AdminOverviewStats)
async def get_admin_overview(
    current_user: dict = Depends(require_any_admin),
) -> AdminOverviewStats:
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value
    college_id = None if is_super else str(current_user.get("college_id") or "")

    return AdminOverviewStats(
        scope="platform" if is_super else "college",
        users_count=_count_rows(Tables.USER_PROFILES, college_id),
        lost_items_count=_count_rows(Tables.LOST_ITEMS, college_id),
        found_items_count=_count_rows(Tables.FOUND_ITEMS, college_id),
        claims_under_review_count=_count_rows(
            Tables.CLAIMS, college_id, {"status": ClaimStatus.UNDER_REVIEW.value}
        ),
        returned_items_count=_count_rows(
            Tables.FOUND_ITEMS, college_id, {"status": ItemStatus.RETURNED.value}
        ),
    )


@router.get("/claims/review-queue", response_model=list[ClaimReviewItem])
async def list_claims_for_review(
    current_user: dict = Depends(require_any_admin),
) -> list[ClaimReviewItem]:
    admin_client = get_supabase_admin_client()
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value

    query = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .in_("status", [ClaimStatus.UNDER_REVIEW.value, ClaimStatus.PENDING_VERIFICATION.value])
        .order("created_at", desc=True)
        .limit(50)
    )
    if not is_super:
        query = query.eq("college_id", str(current_user.get("college_id") or ""))

    resp = query.execute()
    rows = resp.data or []
    if not rows:
        return []

    found_ids = list({str(r["found_item_id"]) for r in rows})
    claimant_ids = list({str(r["claimant_id"]) for r in rows})

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS).select("id, title").in_("id", found_ids).execute()
    )
    user_resp = (
        admin_client.table(Tables.USER_PROFILES)
        .select("id, full_name")
        .in_("id", claimant_ids)
        .execute()
    )
    found_map = {str(x["id"]): x["title"] for x in (found_resp.data or [])}
    user_map = {str(x["id"]): x["full_name"] for x in (user_resp.data or [])}

    return [
        ClaimReviewItem(
            id=r["id"],
            college_id=r["college_id"],
            found_item_id=r["found_item_id"],
            found_item_title=found_map.get(str(r["found_item_id"])),
            claimant_id=r["claimant_id"],
            claimant_name=user_map.get(str(r["claimant_id"])),
            status=r["status"],
            statement=r.get("admin_notes"),
            attempt_count=int(r.get("attempt_count", 0)),
            requires_admin_review=bool(r.get("requires_admin_review", False)),
            created_at=r["created_at"],
        )
        for r in rows
    ]


@router.post("/claims/{claim_id}/decision")
async def decide_claim(
    claim_id: UUID,
    payload: ClaimDecisionRequest,
    current_user: dict = Depends(require_any_admin),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value

    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if not is_super and str(claim["college_id"]) != str(current_user.get("college_id")):
        raise ForbiddenError("Cannot moderate claims from another college.")

    db_status = ClaimStatus.VERIFIED.value if payload.decision == "approved" else ClaimStatus.REJECTED.value

    if db_status == ClaimStatus.VERIFIED.value:
        existing = (
            admin_client.table(Tables.CLAIMS)
            .select("id")
            .eq("found_item_id", claim["found_item_id"])
            .in_("status", [ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value])
            .neq("id", str(claim_id))
            .limit(1)
            .execute()
        )
        if existing.data:
            raise AppError(
                "Another claim for this item is already verified.",
                status_code=status.HTTP_409_CONFLICT,
            )

    admin_client.table(Tables.CLAIMS).update(
        {
            "status": db_status,
            "admin_reviewer_id": str(current_user["id"]),
            "admin_notes": payload.review_notes.strip() if payload.review_notes else None,
        }
    ).eq("id", str(claim_id)).execute()

    if db_status == ClaimStatus.VERIFIED.value:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.CLAIM_PENDING.value}
        ).eq("id", claim["found_item_id"]).execute()

    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(claim["college_id"]),
        action=f"claim_{payload.decision}",
        entity_type="claims",
        entity_id=str(claim_id),
        details={"review_notes": payload.review_notes or ""},
    )

    create_notification(
        user_id=str(claim["claimant_id"]),
        college_id=str(claim["college_id"]),
        notification_type="verification_result",
        title=f"Claim {payload.decision}",
        body=(
            "A campus administrator approved your claim. Secure messaging is now unlocked."
            if payload.decision == "approved"
            else "A campus administrator rejected your claim."
        ),
        metadata={"claim_id": str(claim_id), "decision": payload.decision},
    )
    return {"claim_id": str(claim_id), "status": db_status}


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    current_user: dict = Depends(require_any_admin),
) -> list[AuditLogResponse]:
    admin_client = get_supabase_admin_client()
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value

    query = admin_client.table(Tables.AUDIT_LOGS).select("*").order("created_at", desc=True).limit(50)
    if not is_super:
        query = query.eq("college_id", str(current_user.get("college_id") or ""))

    resp = query.execute()
    return [
        AuditLogResponse(
            id=r["id"],
            college_id=r.get("college_id"),
            actor_id=r.get("actor_id"),
            action=r["action"],
            entity_type=r.get("target_table") or "",
            entity_id=r.get("target_id"),
            details=r.get("details") or {},
            created_at=r["created_at"],
        )
        for r in (resp.data or [])
    ]


@router.get("/colleges", response_model=list[CollegeAdminResponse])
async def list_all_colleges(
    _current_user: dict = Depends(require_super_admin),
) -> list[CollegeAdminResponse]:
    admin_client = get_supabase_admin_client()
    resp = admin_client.table(Tables.COLLEGES).select("*").order("created_at", desc=True).execute()
    return [
        CollegeAdminResponse(
            id=r["id"],
            name=r["name"],
            slug=r["slug"],
            domain=(r.get("email_domains") or [None])[0],
            city=r.get("city"),
            state=None,
            country=r.get("country") or "IN",
            is_active=bool(r.get("is_active", True)),
            created_at=r["created_at"],
        )
        for r in (resp.data or [])
    ]


@router.post(
    "/colleges",
    response_model=CollegeAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_college(
    payload: CollegeCreateRequest,
    current_user: dict = Depends(require_super_admin),
) -> CollegeAdminResponse:
    admin_client = get_supabase_admin_client()
    try:
        resp = (
            admin_client.table(Tables.COLLEGES)
            .insert(
                {
                    "name": payload.name.strip(),
                    "slug": payload.slug.strip().lower(),
                    "email_domains": [payload.domain.strip().lower()] if payload.domain else [],
                    "city": payload.city.strip() if payload.city else None,
                    "country": payload.country.strip() or "IN",
                    "is_active": True,
                }
            )
            .execute()
        )
    except Exception as exc:
        raise AppError(
            "Could not register college. The slug may already exist.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    created = resp.data[0]
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(created["id"]),
        action="college_registered",
        entity_type="colleges",
        entity_id=str(created["id"]),
        details={"name": created["name"], "slug": created["slug"]},
    )
    return CollegeAdminResponse(
        id=created["id"],
        name=created["name"],
        slug=created["slug"],
        domain=(created.get("email_domains") or [None])[0],
        city=created.get("city"),
        state=None,
        country=created.get("country") or "IN",
        is_active=bool(created.get("is_active", True)),
        created_at=created["created_at"],
    )


@router.patch("/colleges/{college_id}/status", response_model=CollegeAdminResponse)
async def toggle_college_status(
    college_id: UUID,
    is_active: bool,
    current_user: dict = Depends(require_super_admin),
) -> CollegeAdminResponse:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.COLLEGES)
        .update({"is_active": is_active})
        .eq("id", str(college_id))
        .execute()
    )
    if not resp.data:
        raise AppError("College not found.", status_code=status.HTTP_404_NOT_FOUND)
    updated = resp.data[0]
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(college_id),
        action="college_activated" if is_active else "college_deactivated",
        entity_type="colleges",
        entity_id=str(college_id),
    )
    return CollegeAdminResponse(
        id=updated["id"],
        name=updated["name"],
        slug=updated["slug"],
        domain=(updated.get("email_domains") or [None])[0],
        city=updated.get("city"),
        state=None,
        country=updated.get("country") or "IN",
        is_active=bool(updated.get("is_active", True)),
        created_at=updated["created_at"],
    )
