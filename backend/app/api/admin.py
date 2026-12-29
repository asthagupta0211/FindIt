"""College Administrator and Platform Super Administrator routes (Phase 7)."""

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
                "entity_type": entity_type,
                "entity_id": entity_id,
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
    """Return college-scoped or platform-wide summary metrics."""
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
    """List claims requiring manual administrator review."""
    admin_client = get_supabase_admin_client()
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value

    query = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .in_("status", [ClaimStatus.UNDER_REVIEW.value, ClaimStatus.VERIFICATION_REQUIRED.value])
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
            statement=r.get("statement"),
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
    """Approve or reject a claim manually, writing an immutable audit log entry."""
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

    if payload.decision == ClaimStatus.APPROVED.value:
        existing = (
            admin_client.table(Tables.CLAIMS)
            .select("id")
            .eq("found_item_id", claim["found_item_id"])
            .eq("status", ClaimStatus.APPROVED.value)
            .neq("id", str(claim_id))
            .limit(1)
            .execute()
        )
        if existing.data:
            raise AppError(
                "Another claim for this item is already approved.",
                status_code=status.HTTP_409_CONFLICT,
            )

    admin_client.table(Tables.CLAIMS).update(
        {
            "status": payload.decision,
            "reviewed_by": str(current_user["id"]),
            "review_notes": payload.review_notes.strip() if payload.review_notes else None,
        }
    ).eq("id", str(claim_id)).execute()

    if payload.decision == ClaimStatus.APPROVED.value:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.VERIFIED.value}
        ).eq("id", claim["found_item_id"]).execute()

    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(claim["college_id"]),
        action=f"claim_{payload.decision}",
        entity_type="claim",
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

    return {"claim_id": str(claim_id), "status": payload.decision}


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    current_user: dict = Depends(require_any_admin),
) -> list[AuditLogResponse]:
    """List recent audit logs (scoped to own college for college_admin)."""
    admin_client = get_supabase_admin_client()
    is_super = current_user.get("role") == UserRole.SUPER_ADMIN.value

    query = admin_client.table(Tables.AUDIT_LOGS).select("*").order("created_at", desc=True).limit(50)
    if not is_super:
        query = query.eq("college_id", str(current_user.get("college_id") or ""))

    resp = query.execute()
    return [AuditLogResponse(**r) for r in (resp.data or [])]


@router.get("/colleges", response_model=list[CollegeAdminResponse])
async def list_all_colleges(
    _current_user: dict = Depends(require_super_admin),
) -> list[CollegeAdminResponse]:
    """Super admin only: list all colleges including inactive ones."""
    admin_client = get_supabase_admin_client()
    resp = admin_client.table(Tables.COLLEGES).select("*").order("created_at", desc=True).execute()
    return [CollegeAdminResponse(**r) for r in (resp.data or [])]


@router.post(
    "/colleges",
    response_model=CollegeAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_college(
    payload: CollegeCreateRequest,
    current_user: dict = Depends(require_super_admin),
) -> CollegeAdminResponse:
    """Super admin only: register a new independent college tenant."""
    admin_client = get_supabase_admin_client()
    try:
        resp = (
            admin_client.table(Tables.COLLEGES)
            .insert(
                {
                    "name": payload.name.strip(),
                    "slug": payload.slug.strip().lower(),
                    "domain": payload.domain.strip().lower() if payload.domain else None,
                    "city": payload.city.strip() if payload.city else None,
                    "state": payload.state.strip() if payload.state else None,
                    "country": payload.country.strip(),
                    "is_active": True,
                }
            )
            .execute()
        )
    except Exception as exc:
        raise AppError(
            "Could not register college. The slug or domain may already exist.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    created = resp.data[0]
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(created["id"]),
        action="college_registered",
        entity_type="college",
        entity_id=str(created["id"]),
        details={"name": created["name"], "slug": created["slug"]},
    )
    return CollegeAdminResponse(**created)


@router.patch("/colleges/{college_id}/status", response_model=CollegeAdminResponse)
async def toggle_college_status(
    college_id: UUID,
    is_active: bool,
    current_user: dict = Depends(require_super_admin),
) -> CollegeAdminResponse:
    """Super admin only: activate or deactivate a college."""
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
        entity_type="college",
        entity_id=str(college_id),
    )
    return CollegeAdminResponse(**updated)
