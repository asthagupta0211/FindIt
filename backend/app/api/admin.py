"""College Administrator and Platform Super Administrator routes (aligned with live Supabase DB)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.api.auth import invalidate_colleges_cache
from app.core.exceptions import AppError, ForbiddenError
from app.core.logging import get_logger
from app.core.security import invalidate_user_auth_cache, require_roles
from app.database.models import ClaimStatus, ItemStatus, Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.admin import (
    AdminBootstrapResponse,
    AdminItemModerationRow,
    AdminItemStatusUpdateRequest,
    AdminOverviewStats,
    AdminUserItem,
    AuditLogResponse,
    ClaimDecisionRequest,
    ClaimReviewItem,
    CollegeAdminResponse,
    CollegeCreateRequest,
    UserRoleUpdateRequest,
    UserStatusUpdateRequest,
)
from app.services.notification_service import create_notification

logger = get_logger(__name__)
router = APIRouter(prefix="/admin", tags=["Administration"])

require_any_admin = require_roles(UserRole.COLLEGE_ADMIN.value, UserRole.SUPER_ADMIN.value)
require_super_admin = require_roles(UserRole.SUPER_ADMIN.value)


def _require_college_scope(current_user: dict) -> str | None:
    """Return None for super_admin (platform scope), or a validated college_id for college_admin."""
    if current_user.get("role") == UserRole.SUPER_ADMIN.value:
        return None
    college_id = current_user.get("college_id")
    if not college_id:
        raise ForbiddenError("College administrator account is not assigned to a college.")
    return str(college_id)


def _write_audit_log(
    actor_id: str,
    college_id: str | None,
    action: str,
    entity_type: str,
    entity_id: str | None = None,
    details: dict | None = None,
    ip_address: str | None = None,
) -> None:
    try:
        admin_client = get_supabase_admin_client()
        row: dict = {
            "college_id": college_id,
            "actor_id": actor_id,
            "action": action,
            "target_table": entity_type,
            "target_id": entity_id,
            "details": details or {},
        }
        if ip_address:
            row["ip_address"] = ip_address
        admin_client.table(Tables.AUDIT_LOGS).insert(row).execute()
    except Exception as exc:
        logger.warning("Failed to write audit log: %s", exc)


def _count_rows(table: str, college_id: str | None = None, extra_eq: dict | None = None) -> int:
    admin_client = get_supabase_admin_client()
    query = admin_client.table(table).select("id", count="exact")
    if college_id is not None:
        query = query.eq("college_id", college_id)
    if extra_eq:
        for k, v in extra_eq.items():
            query = query.eq(k, v)
    resp = query.limit(1).execute()
    return int(resp.count or 0)


def _college_name_map(college_ids: list[str]) -> dict[str, str]:
    ids = list({c for c in college_ids if c})
    if not ids:
        return {}
    admin_client = get_supabase_admin_client()
    resp = admin_client.table(Tables.COLLEGES).select("id, name").in_("id", ids).execute()
    return {str(r["id"]): r["name"] for r in (resp.data or [])}


def _user_name_map(user_ids: list[str]) -> dict[str, str]:
    ids = list({u for u in user_ids if u})
    if not ids:
        return {}
    admin_client = get_supabase_admin_client()
    resp = admin_client.table(Tables.USER_PROFILES).select("id, full_name").in_("id", ids).execute()
    return {str(r["id"]): r["full_name"] for r in (resp.data or [])}


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/overview", response_model=AdminOverviewStats)
async def get_admin_overview(
    current_user: dict = Depends(require_any_admin),
) -> AdminOverviewStats:
    college_id = _require_college_scope(current_user)
    is_super = college_id is None

    with ThreadPoolExecutor(max_workers=5) as pool:
        f_users = pool.submit(_count_rows, Tables.USER_PROFILES, college_id)
        f_lost = pool.submit(_count_rows, Tables.LOST_ITEMS, college_id)
        f_found = pool.submit(_count_rows, Tables.FOUND_ITEMS, college_id)
        f_review = pool.submit(
            _count_rows, Tables.CLAIMS, college_id, {"status": ClaimStatus.UNDER_REVIEW.value}
        )
        f_returned = pool.submit(
            _count_rows, Tables.FOUND_ITEMS, college_id, {"status": ItemStatus.RETURNED.value}
        )
        return AdminOverviewStats(
            scope="platform" if is_super else "college",
            users_count=f_users.result(),
            lost_items_count=f_lost.result(),
            found_items_count=f_found.result(),
            claims_under_review_count=f_review.result(),
            returned_items_count=f_returned.result(),
        )


@router.get("/bootstrap", response_model=AdminBootstrapResponse)
async def get_admin_bootstrap(
    current_user: dict = Depends(require_any_admin),
) -> AdminBootstrapResponse:
    """Single parallelized admin payload replacing 6 sequential/duplicate API requests."""
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)
    is_super = college_scope is None

    def _fetch_colleges():
        q = admin_client.table(Tables.COLLEGES).select("*").order("created_at", desc=True)
        if not is_super:
            q = q.eq("id", college_scope)
        return q.execute().data or []

    def _fetch_users():
        q = (
            admin_client.table(Tables.USER_PROFILES)
            .select(
                "id, email, full_name, role, college_id, student_id_code, department, email_verified, is_suspended, created_at"
            )
            .order("created_at", desc=True)
            .limit(200)
        )
        if college_scope is not None:
            q = q.eq("college_id", college_scope)
        return q.execute().data or []

    def _fetch_found():
        q = (
            admin_client.table(Tables.FOUND_ITEMS)
            .select("id, college_id, finder_id, title, category, status, is_high_value, created_at")
            .order("created_at", desc=True)
            .limit(100)
        )
        if college_scope is not None:
            q = q.eq("college_id", college_scope)
        return q.execute().data or []

    def _fetch_lost():
        q = (
            admin_client.table(Tables.LOST_ITEMS)
            .select("id, college_id, reporter_id, title, category, status, is_high_value, created_at")
            .order("created_at", desc=True)
            .limit(100)
        )
        if college_scope is not None:
            q = q.eq("college_id", college_scope)
        return q.execute().data or []

    def _fetch_claims():
        q = (
            admin_client.table(Tables.CLAIMS)
            .select("*")
            .in_("status", [ClaimStatus.UNDER_REVIEW.value, ClaimStatus.PENDING_VERIFICATION.value])
            .order("created_at", desc=True)
            .limit(50)
        )
        if college_scope is not None:
            q = q.eq("college_id", college_scope)
        return q.execute().data or []

    def _fetch_logs():
        q = admin_client.table(Tables.AUDIT_LOGS).select("*").order("created_at", desc=True).limit(100)
        if college_scope is not None:
            q = q.eq("college_id", college_scope)
        return q.execute().data or []

    with ThreadPoolExecutor(max_workers=6) as pool:
        f_colleges = pool.submit(_fetch_colleges)
        f_users = pool.submit(_fetch_users)
        f_found = pool.submit(_fetch_found)
        f_lost = pool.submit(_fetch_lost)
        f_claims = pool.submit(_fetch_claims)
        f_logs = pool.submit(_fetch_logs)

        college_rows = f_colleges.result()
        user_rows = f_users.result()
        found_rows = f_found.result()
        lost_rows = f_lost.result()
        claim_rows = f_claims.result()
        log_rows = f_logs.result()

    # Reuse fetched arrays for stats counts when under query limits (saves 5 DB round-trips!)
    with ThreadPoolExecutor(max_workers=5) as pool:
        f_c_users = pool.submit(_count_rows, Tables.USER_PROFILES, college_scope) if len(user_rows) >= 200 else None
        f_c_lost = pool.submit(_count_rows, Tables.LOST_ITEMS, college_scope) if len(lost_rows) >= 100 else None
        f_c_found = pool.submit(_count_rows, Tables.FOUND_ITEMS, college_scope) if len(found_rows) >= 100 else None
        f_c_review = (
            pool.submit(_count_rows, Tables.CLAIMS, college_scope, {"status": ClaimStatus.UNDER_REVIEW.value})
            if len(claim_rows) >= 50
            else None
        )
        f_c_returned = (
            pool.submit(_count_rows, Tables.FOUND_ITEMS, college_scope, {"status": ItemStatus.RETURNED.value})
            if len(found_rows) >= 100
            else None
        )

        stats = AdminOverviewStats(
            scope="platform" if is_super else "college",
            users_count=f_c_users.result() if f_c_users else len(user_rows),
            lost_items_count=f_c_lost.result() if f_c_lost else len(lost_rows),
            found_items_count=f_c_found.result() if f_c_found else len(found_rows),
            claims_under_review_count=(
                f_c_review.result()
                if f_c_review
                else sum(1 for r in claim_rows if r.get("status") == ClaimStatus.UNDER_REVIEW.value)
            ),
            returned_items_count=(
                f_c_returned.result()
                if f_c_returned
                else sum(1 for r in found_rows if r.get("status") == ItemStatus.RETURNED.value)
            ),
        )

    college_map = {str(r["id"]): r["name"] for r in college_rows}
    user_map = {str(r["id"]): r["full_name"] for r in user_rows}
    found_map = {str(r["id"]): r for r in found_rows}

    role_rank = {
        UserRole.SUPER_ADMIN.value: 0,
        UserRole.COLLEGE_ADMIN.value: 1,
        UserRole.STUDENT.value: 2,
    }
    user_rows_sorted = sorted(
        user_rows,
        key=lambda r: (role_rank.get(r.get("role"), 9), (r.get("full_name") or "").lower()),
    )

    users = [
        AdminUserItem(
            id=r["id"],
            email=r["email"],
            full_name=r["full_name"],
            role=r["role"],
            college_id=r.get("college_id"),
            college_name=college_map.get(str(r.get("college_id") or "")),
            student_id=r.get("student_id_code"),
            department=r.get("department"),
            email_verified=bool(r.get("email_verified", False)),
            is_suspended=bool(r.get("is_suspended", False)),
            created_at=r.get("created_at"),
        )
        for r in user_rows_sorted
    ]

    queue = [
        ClaimReviewItem(
            id=r["id"],
            college_id=r["college_id"],
            college_name=college_map.get(str(r["college_id"])),
            found_item_id=r["found_item_id"],
            found_item_title=found_map.get(str(r["found_item_id"]), {}).get("title"),
            found_item_status=found_map.get(str(r["found_item_id"]), {}).get("status"),
            claimant_id=r["claimant_id"],
            claimant_name=user_map.get(str(r["claimant_id"])),
            status=r["status"],
            statement=r.get("claimant_statement"),
            review_notes=r.get("admin_notes"),
            attempt_count=int(r.get("attempt_count", 0)),
            requires_admin_review=bool(r.get("requires_admin_review", False)),
            created_at=r["created_at"],
        )
        for r in claim_rows
    ]

    items: list[AdminItemModerationRow] = []
    for r in found_rows:
        items.append(
            AdminItemModerationRow(
                id=r["id"],
                kind="found",
                college_id=r["college_id"],
                college_name=college_map.get(str(r["college_id"])),
                reporter_id=r["finder_id"],
                reporter_name=user_map.get(str(r["finder_id"])),
                title=r["title"],
                category=r["category"],
                status=r["status"],
                is_high_value=bool(r.get("is_high_value", False)),
                created_at=r["created_at"],
            )
        )
    for r in lost_rows:
        items.append(
            AdminItemModerationRow(
                id=r["id"],
                kind="lost",
                college_id=r["college_id"],
                college_name=college_map.get(str(r["college_id"])),
                reporter_id=r["reporter_id"],
                reporter_name=user_map.get(str(r["reporter_id"])),
                title=r["title"],
                category=r["category"],
                status=r["status"],
                is_high_value=bool(r.get("is_high_value", False)),
                created_at=r["created_at"],
            )
        )
    items.sort(key=lambda x: x.created_at, reverse=True)

    logs = [
        AuditLogResponse(
            id=r["id"],
            college_id=r.get("college_id"),
            actor_id=r.get("actor_id"),
            actor_name=user_map.get(str(r.get("actor_id") or "")),
            action=r["action"],
            entity_type=r.get("target_table") or "",
            entity_id=r.get("target_id"),
            details=r.get("details") or {},
            created_at=r["created_at"],
        )
        for r in log_rows
    ]

    colleges = (
        [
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
            for r in college_rows
        ]
        if is_super
        else []
    )

    return AdminBootstrapResponse(
        stats=stats,
        queue=queue,
        users=users,
        items=items[:150],
        logs=logs,
        colleges=colleges,
    )


@router.get("/claims/review-queue", response_model=list[ClaimReviewItem])
async def list_claims_for_review(
    current_user: dict = Depends(require_any_admin),
) -> list[ClaimReviewItem]:
    admin_client = get_supabase_admin_client()
    college_id = _require_college_scope(current_user)

    query = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .in_("status", [ClaimStatus.UNDER_REVIEW.value, ClaimStatus.PENDING_VERIFICATION.value])
        .order("created_at", desc=True)
        .limit(50)
    )
    if college_id is not None:
        query = query.eq("college_id", college_id)

    resp = query.execute()
    rows = resp.data or []
    if not rows:
        return []

    found_ids = list({str(r["found_item_id"]) for r in rows})
    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("id, title, status")
        .in_("id", found_ids)
        .execute()
    )
    found_map = {str(x["id"]): x for x in (found_resp.data or [])}
    user_map = _user_name_map([str(r["claimant_id"]) for r in rows])
    college_map = _college_name_map([str(r["college_id"]) for r in rows])

    return [
        ClaimReviewItem(
            id=r["id"],
            college_id=r["college_id"],
            college_name=college_map.get(str(r["college_id"])),
            found_item_id=r["found_item_id"],
            found_item_title=found_map.get(str(r["found_item_id"]), {}).get("title"),
            found_item_status=found_map.get(str(r["found_item_id"]), {}).get("status"),
            claimant_id=r["claimant_id"],
            claimant_name=user_map.get(str(r["claimant_id"])),
            status=r["status"],
            statement=r.get("claimant_statement"),
            review_notes=r.get("admin_notes"),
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
    request: Request,
    current_user: dict = Depends(require_any_admin),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)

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
    if college_scope is not None and str(claim["college_id"]) != college_scope:
        raise ForbiddenError("Cannot moderate claims from another college.")

    if claim["status"] not in (
        ClaimStatus.UNDER_REVIEW.value,
        ClaimStatus.PENDING_VERIFICATION.value,
    ):
        raise AppError(
            f"Cannot decide a claim that is already '{claim['status']}'.",
            status_code=status.HTTP_409_CONFLICT,
        )

    db_status = (
        ClaimStatus.VERIFIED.value
        if payload.decision == "approved"
        else ClaimStatus.REJECTED.value
    )
    now_iso = datetime.now(timezone.utc).isoformat()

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

    update_fields: dict = {
        "status": db_status,
        "admin_reviewer_id": str(current_user["id"]),
        "admin_notes": payload.review_notes.strip() if payload.review_notes else None,
        "cooldown_until": None,
    }
    if db_status == ClaimStatus.VERIFIED.value:
        update_fields["verified_at"] = now_iso

    admin_client.table(Tables.CLAIMS).update(update_fields).eq("id", str(claim_id)).execute()

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("id, finder_id, status, title")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    found_item = found_resp.data if found_resp else None

    if db_status == ClaimStatus.VERIFIED.value:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.CLAIM_PENDING.value}
        ).eq("id", claim["found_item_id"]).execute()
        if claim.get("match_id"):
            admin_client.table(Tables.MATCHES).update({"status": "confirmed"}).eq(
                "id", claim["match_id"]
            ).execute()
    elif (
        found_item
        and found_item.get("status") == ItemStatus.CLAIM_PENDING.value
    ):
        other_verified = (
            admin_client.table(Tables.CLAIMS)
            .select("id")
            .eq("found_item_id", claim["found_item_id"])
            .in_("status", [ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value])
            .limit(1)
            .execute()
        )
        if not other_verified.data:
            admin_client.table(Tables.FOUND_ITEMS).update(
                {"status": ItemStatus.OPEN.value}
            ).eq("id", claim["found_item_id"]).execute()

    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(claim["college_id"]),
        action=f"claim_{payload.decision}",
        entity_type="claims",
        entity_id=str(claim_id),
        details={
            "review_notes": payload.review_notes.strip() if payload.review_notes else "",
            "previous_status": claim["status"],
            "new_status": db_status,
        },
        ip_address=_client_ip(request),
    )

    item_title = found_item.get("title") if found_item else "found item"
    create_notification(
        user_id=str(claim["claimant_id"]),
        college_id=str(claim["college_id"]),
        notification_type="verification_result",
        title=f"Claim {payload.decision}",
        body=(
            f"A campus administrator approved your claim for '{item_title}'. Secure messaging is now unlocked."
            if payload.decision == "approved"
            else f"A campus administrator rejected your claim for '{item_title}'."
            + (f" Note: {payload.review_notes.strip()}" if payload.review_notes else "")
        ),
        metadata={"claim_id": str(claim_id), "decision": payload.decision},
    )
    if payload.decision == "approved" and found_item and found_item.get("finder_id"):
        create_notification(
            user_id=str(found_item["finder_id"]),
            college_id=str(claim["college_id"]),
            notification_type="verification_result",
            title="Claim approved on your found item",
            body=f"An administrator approved a claim for '{item_title}'. Secure messaging is now unlocked to coordinate return.",
            metadata={"claim_id": str(claim_id), "found_item_id": str(claim["found_item_id"])},
        )
    return {"claim_id": str(claim_id), "status": db_status}


@router.get("/users", response_model=list[AdminUserItem])
async def list_users(
    current_user: dict = Depends(require_any_admin),
) -> list[AdminUserItem]:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)

    query = (
        admin_client.table(Tables.USER_PROFILES)
        .select(
            "id, email, full_name, role, college_id, student_id_code, department, email_verified, is_suspended, created_at"
        )
        .order("created_at", desc=True)
        .limit(200)
    )
    if college_scope is not None:
        query = query.eq("college_id", college_scope)

    resp = query.execute()
    rows = resp.data or []
    college_map = _college_name_map([str(r.get("college_id") or "") for r in rows])

    role_rank = {
        UserRole.SUPER_ADMIN.value: 0,
        UserRole.COLLEGE_ADMIN.value: 1,
        UserRole.STUDENT.value: 2,
    }
    rows.sort(
        key=lambda r: (role_rank.get(r.get("role"), 9), (r.get("full_name") or "").lower())
    )

    return [
        AdminUserItem(
            id=r["id"],
            email=r["email"],
            full_name=r["full_name"],
            role=r["role"],
            college_id=r.get("college_id"),
            college_name=college_map.get(str(r.get("college_id") or "")),
            student_id=r.get("student_id_code"),
            department=r.get("department"),
            email_verified=bool(r.get("email_verified", False)),
            is_suspended=bool(r.get("is_suspended", False)),
            created_at=r.get("created_at"),
        )
        for r in rows
    ]


@router.patch("/users/{user_id}/role", response_model=AdminUserItem)
async def update_user_role(
    user_id: UUID,
    payload: UserRoleUpdateRequest,
    request: Request,
    current_user: dict = Depends(require_super_admin),
) -> AdminUserItem:
    admin_client = get_supabase_admin_client()
    target_id = str(user_id)

    if target_id == str(current_user["id"]) and payload.role != UserRole.SUPER_ADMIN.value:
        raise AppError(
            "You cannot remove your own super administrator role.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    existing_resp = (
        admin_client.table(Tables.USER_PROFILES)
        .select("*")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = existing_resp.data if existing_resp else None
    if not target:
        raise AppError("User not found.", status_code=status.HTTP_404_NOT_FOUND)

    new_college_id = (
        str(payload.college_id) if payload.college_id else (str(target["college_id"]) if target.get("college_id") else None)
    )
    if payload.role == UserRole.COLLEGE_ADMIN.value and not new_college_id:
        raise AppError(
            "A college must be assigned when granting the college_admin role.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if payload.college_id:
        college_check = (
            admin_client.table(Tables.COLLEGES)
            .select("id")
            .eq("id", new_college_id)
            .maybe_single()
            .execute()
        )
        if not (college_check and college_check.data):
            raise AppError("Assigned college not found.", status_code=status.HTTP_404_NOT_FOUND)

    update_payload: dict = {"role": payload.role}
    if payload.college_id is not None:
        update_payload["college_id"] = str(payload.college_id)

    resp = (
        admin_client.table(Tables.USER_PROFILES)
        .update(update_payload)
        .eq("id", target_id)
        .execute()
    )
    updated = resp.data[0]
    invalidate_user_auth_cache(target_id)

    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=updated.get("college_id"),
        action="user_role_updated",
        entity_type="users",
        entity_id=target_id,
        details={
            "previous_role": target.get("role"),
            "new_role": payload.role,
            "email": updated.get("email"),
        },
        ip_address=_client_ip(request),
    )

    college_map = _college_name_map([str(updated.get("college_id") or "")])
    return AdminUserItem(
        id=updated["id"],
        email=updated["email"],
        full_name=updated["full_name"],
        role=updated["role"],
        college_id=updated.get("college_id"),
        college_name=college_map.get(str(updated.get("college_id") or "")),
        student_id=updated.get("student_id_code"),
        department=updated.get("department"),
        email_verified=bool(updated.get("email_verified", False)),
        is_suspended=bool(updated.get("is_suspended", False)),
        created_at=updated.get("created_at"),
    )


@router.patch("/users/{user_id}/status", response_model=AdminUserItem)
async def update_user_status(
    user_id: UUID,
    payload: UserStatusUpdateRequest,
    request: Request,
    current_user: dict = Depends(require_any_admin),
) -> AdminUserItem:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)
    is_super = college_scope is None
    target_id = str(user_id)

    if target_id == str(current_user["id"]):
        raise AppError(
            "You cannot suspend or unsuspend your own account.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    existing_resp = (
        admin_client.table(Tables.USER_PROFILES)
        .select("*")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = existing_resp.data if existing_resp else None
    if not target:
        raise AppError("User not found.", status_code=status.HTTP_404_NOT_FOUND)

    if not is_super:
        if str(target.get("college_id") or "") != college_scope:
            raise ForbiddenError("Cannot manage users from another college.")
        if target.get("role") != UserRole.STUDENT.value:
            raise ForbiddenError("College administrators can only suspend or unsuspend student accounts.")

    resp = (
        admin_client.table(Tables.USER_PROFILES)
        .update({"is_suspended": payload.is_suspended})
        .eq("id", target_id)
        .execute()
    )
    updated = resp.data[0]
    invalidate_user_auth_cache(target_id)

    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=updated.get("college_id"),
        action="user_suspended" if payload.is_suspended else "user_reactivated",
        entity_type="users",
        entity_id=target_id,
        details={"email": updated.get("email"), "is_suspended": payload.is_suspended},
        ip_address=_client_ip(request),
    )

    college_map = _college_name_map([str(updated.get("college_id") or "")])
    return AdminUserItem(
        id=updated["id"],
        email=updated["email"],
        full_name=updated["full_name"],
        role=updated["role"],
        college_id=updated.get("college_id"),
        college_name=college_map.get(str(updated.get("college_id") or "")),
        student_id=updated.get("student_id_code"),
        department=updated.get("department"),
        email_verified=bool(updated.get("email_verified", False)),
        is_suspended=bool(updated.get("is_suspended", False)),
        created_at=updated.get("created_at"),
    )


@router.get("/items", response_model=list[AdminItemModerationRow])
async def list_items_for_moderation(
    current_user: dict = Depends(require_any_admin),
) -> list[AdminItemModerationRow]:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)

    found_q = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("id, college_id, finder_id, title, category, status, is_high_value, created_at")
        .order("created_at", desc=True)
        .limit(100)
    )
    lost_q = (
        admin_client.table(Tables.LOST_ITEMS)
        .select("id, college_id, reporter_id, title, category, status, is_high_value, created_at")
        .order("created_at", desc=True)
        .limit(100)
    )
    if college_scope is not None:
        found_q = found_q.eq("college_id", college_scope)
        lost_q = lost_q.eq("college_id", college_scope)

    found_rows = found_q.execute().data or []
    lost_rows = lost_q.execute().data or []

    college_map = _college_name_map(
        [str(r["college_id"]) for r in found_rows] + [str(r["college_id"]) for r in lost_rows]
    )
    user_map = _user_name_map(
        [str(r["finder_id"]) for r in found_rows] + [str(r["reporter_id"]) for r in lost_rows]
    )

    items: list[AdminItemModerationRow] = []
    for r in found_rows:
        items.append(
            AdminItemModerationRow(
                id=r["id"],
                kind="found",
                college_id=r["college_id"],
                college_name=college_map.get(str(r["college_id"])),
                reporter_id=r["finder_id"],
                reporter_name=user_map.get(str(r["finder_id"])),
                title=r["title"],
                category=r["category"],
                status=r["status"],
                is_high_value=bool(r.get("is_high_value", False)),
                created_at=r["created_at"],
            )
        )
    for r in lost_rows:
        items.append(
            AdminItemModerationRow(
                id=r["id"],
                kind="lost",
                college_id=r["college_id"],
                college_name=college_map.get(str(r["college_id"])),
                reporter_id=r["reporter_id"],
                reporter_name=user_map.get(str(r["reporter_id"])),
                title=r["title"],
                category=r["category"],
                status=r["status"],
                is_high_value=bool(r.get("is_high_value", False)),
                created_at=r["created_at"],
            )
        )
    items.sort(key=lambda x: x.created_at, reverse=True)
    return items[:150]


@router.patch("/items/{kind}/{item_id}/status")
async def moderate_item_status(
    kind: Literal["lost", "found"],
    item_id: UUID,
    payload: AdminItemStatusUpdateRequest,
    request: Request,
    current_user: dict = Depends(require_any_admin),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)
    table = Tables.FOUND_ITEMS if kind == "found" else Tables.LOST_ITEMS

    item_resp = (
        admin_client.table(table)
        .select("id, college_id, status, title")
        .eq("id", str(item_id))
        .maybe_single()
        .execute()
    )
    item = item_resp.data if item_resp else None
    if not item:
        raise AppError(f"{kind.title()} item not found.", status_code=status.HTTP_404_NOT_FOUND)
    if college_scope is not None and str(item["college_id"]) != college_scope:
        raise ForbiddenError("Cannot moderate listings from another college.")

    admin_client.table(table).update({"status": payload.status}).eq("id", str(item_id)).execute()
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(item["college_id"]),
        action=f"{kind}_item_status_updated",
        entity_type=table,
        entity_id=str(item_id),
        details={
            "title": item.get("title"),
            "previous_status": item.get("status"),
            "new_status": payload.status,
            "reason": payload.reason or "",
        },
        ip_address=_client_ip(request),
    )
    return {"id": str(item_id), "kind": kind, "status": payload.status}


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    current_user: dict = Depends(require_any_admin),
) -> list[AuditLogResponse]:
    admin_client = get_supabase_admin_client()
    college_scope = _require_college_scope(current_user)

    query = admin_client.table(Tables.AUDIT_LOGS).select("*").order("created_at", desc=True).limit(100)
    if college_scope is not None:
        query = query.eq("college_id", college_scope)

    resp = query.execute()
    rows = resp.data or []
    actor_map = _user_name_map([str(r.get("actor_id") or "") for r in rows])
    return [
        AuditLogResponse(
            id=r["id"],
            college_id=r.get("college_id"),
            actor_id=r.get("actor_id"),
            actor_name=actor_map.get(str(r.get("actor_id") or "")),
            action=r["action"],
            entity_type=r.get("target_table") or "",
            entity_id=r.get("target_id"),
            details=r.get("details") or {},
            created_at=r["created_at"],
        )
        for r in rows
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
    request: Request,
    current_user: dict = Depends(require_super_admin),
) -> CollegeAdminResponse:
    admin_client = get_supabase_admin_client()

    has_admin_email = bool(payload.admin_email)
    has_admin_password = bool(payload.admin_password)
    if has_admin_email != has_admin_password:
        raise AppError(
            "Provide both admin email and password (min 8 characters) to create a College Admin, or leave both blank.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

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
    created_college_id = str(created["id"])
    created_admin_email: str | None = None
    admin_created = False

    if has_admin_email and has_admin_password:
        target_email = str(payload.admin_email).strip().lower()
        target_name = (
            payload.admin_name.strip()
            if payload.admin_name and payload.admin_name.strip()
            else f"{created['name']} Admin"
        )
        auth_user_id: str | None = None
        try:
            auth_resp = admin_client.auth.admin.create_user(
                {
                    "email": target_email,
                    "password": payload.admin_password,
                    "email_confirm": True,
                    "user_metadata": {
                        "full_name": target_name,
                        "college_id": created_college_id,
                    },
                }
            )
            auth_user = getattr(auth_resp, "user", None)
            if not auth_user:
                raise RuntimeError("Auth user creation returned empty user.")
            auth_user_id = str(auth_user.id)

            admin_client.table(Tables.USER_PROFILES).upsert(
                {
                    "id": auth_user_id,
                    "college_id": created_college_id,
                    "email": target_email,
                    "full_name": target_name,
                    "role": UserRole.COLLEGE_ADMIN.value,
                    "email_verified": True,
                    "is_suspended": False,
                },
                on_conflict="id",
            ).execute()
            created_admin_email = target_email
            admin_created = True
        except Exception as exc:
            logger.error("Failed to create initial college admin %s: %s", target_email, exc)
            if auth_user_id:
                try:
                    admin_client.auth.admin.delete_user(auth_user_id)
                except Exception:
                    pass
            try:
                admin_client.table(Tables.COLLEGES).delete().eq("id", created_college_id).execute()
            except Exception:
                pass
            raise AppError(
                "Could not create College Admin account. That email may already be in use.",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc

    invalidate_colleges_cache()
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=created_college_id,
        action="college_registered",
        entity_type="colleges",
        entity_id=created_college_id,
        details={
            "name": created["name"],
            "slug": created["slug"],
            "admin_email": created_admin_email,
        },
        ip_address=_client_ip(request),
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
        admin_email=created_admin_email,
        admin_created=admin_created,
    )


@router.patch("/colleges/{college_id}/status", response_model=CollegeAdminResponse)
async def toggle_college_status(
    college_id: UUID,
    is_active: bool,
    request: Request,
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
    invalidate_colleges_cache()
    _write_audit_log(
        actor_id=str(current_user["id"]),
        college_id=str(college_id),
        action="college_activated" if is_active else "college_deactivated",
        entity_type="colleges",
        entity_id=str(college_id),
        ip_address=_client_ip(request),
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
