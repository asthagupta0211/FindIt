"""Notifications and gated in-app messaging API routes (Phase 6)."""

from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.exceptions import AppError, ForbiddenError
from app.core.security import get_current_user
from app.database.models import ClaimStatus, Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.notifications import (
    ConversationSummary,
    MessageCreateRequest,
    MessageResponse,
    NotificationResponse,
)
from app.services.notification_service import create_notification

router = APIRouter(prefix="/notifications", tags=["Notifications & Messaging"])


def _authorize_approved_claim(claim_id: str, current_user: dict) -> tuple[dict, str, str]:
    """Ensure the claim exists, is APPROVED, and caller is claimant, finder, or admin.

    Returns (claim, finder_id, counterpart_user_id).
    """
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, college_id, found_item_id, claimant_id, status")
        .eq("id", claim_id)
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if claim["status"] != ClaimStatus.APPROVED.value:
        raise ForbiddenError(
            "Messaging is locked until ownership verification is approved."
        )

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("finder_id, title, status")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    found_item = found_resp.data if found_resp else None
    if not found_item:
        raise AppError("Associated found item not found.", status_code=status.HTTP_404_NOT_FOUND)

    finder_id = str(found_item["finder_id"])
    claimant_id = str(claim["claimant_id"])
    uid = str(current_user["id"])
    role = current_user.get("role")
    is_admin = role == UserRole.SUPER_ADMIN.value or (
        role == UserRole.COLLEGE_ADMIN.value
        and str(current_user.get("college_id")) == str(claim["college_id"])
    )

    if uid not in (finder_id, claimant_id) and not is_admin:
        raise ForbiddenError("You are not authorized to access this conversation.")

    counterpart_id = finder_id if uid == claimant_id else claimant_id
    return claim, finder_id, counterpart_id


def _get_display_names(user_ids: list[str]) -> dict[str, str]:
    if not user_ids:
        return {}
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.USER_PROFILES)
        .select("id, full_name")
        .in_("id", list(set(user_ids)))
        .execute()
    )
    return {str(r["id"]): r["full_name"] for r in (resp.data or [])}


@router.get("", response_model=list[NotificationResponse])
async def list_notifications(
    current_user: dict = Depends(get_current_user),
) -> list[NotificationResponse]:
    """List notifications for the authenticated user."""
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.NOTIFICATIONS)
        .select("*")
        .eq("user_id", str(current_user["id"]))
        .order("created_at", desc=True)
        .limit(50)
        .execute()
    )
    return [NotificationResponse(**r) for r in (resp.data or [])]


@router.patch("/{notification_id}/read")
async def mark_notification_read(
    notification_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    admin_client.table(Tables.NOTIFICATIONS).update({"is_read": True}).eq(
        "id", str(notification_id)
    ).eq("user_id", str(current_user["id"])).execute()
    return {"id": str(notification_id), "status": "read"}


@router.post("/read-all")
async def mark_all_notifications_read(
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    admin_client.table(Tables.NOTIFICATIONS).update({"is_read": True}).eq(
        "user_id", str(current_user["id"])
    ).eq("is_read", False).execute()
    return {"status": "ok"}


@router.get("/conversations", response_model=list[ConversationSummary])
async def list_conversations(
    current_user: dict = Depends(get_current_user),
) -> list[ConversationSummary]:
    """List approved claim conversations for the current user (no email/phone exposed)."""
    admin_client = get_supabase_admin_client()
    uid = str(current_user["id"])

    my_claims = (
        admin_client.table(Tables.CLAIMS)
        .select("id, found_item_id, claimant_id, status")
        .eq("claimant_id", uid)
        .eq("status", ClaimStatus.APPROVED.value)
        .execute()
    )
    my_found = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("id, title, status, finder_id")
        .eq("finder_id", uid)
        .execute()
    )
    found_map = {str(f["id"]): f for f in (my_found.data or [])}

    conv_claims: dict[str, dict] = {str(c["id"]): c for c in (my_claims.data or [])}
    if found_map:
        incoming = (
            admin_client.table(Tables.CLAIMS)
            .select("id, found_item_id, claimant_id, status")
            .in_("found_item_id", list(found_map.keys()))
            .eq("status", ClaimStatus.APPROVED.value)
            .execute()
        )
        for c in incoming.data or []:
            conv_claims[str(c["id"])] = c

    if not conv_claims:
        return []

    missing_found_ids = [
        str(c["found_item_id"])
        for c in conv_claims.values()
        if str(c["found_item_id"]) not in found_map
    ]
    if missing_found_ids:
        extra_found = (
            admin_client.table(Tables.FOUND_ITEMS)
            .select("id, title, status, finder_id")
            .in_("id", list(set(missing_found_ids)))
            .execute()
        )
        for f in extra_found.data or []:
            found_map[str(f["id"])] = f

    counterpart_ids: list[str] = []
    for c in conv_claims.values():
        fi = found_map.get(str(c["found_item_id"]))
        if not fi:
            continue
        cp_id = str(fi["finder_id"]) if str(c["claimant_id"]) == uid else str(c["claimant_id"])
        counterpart_ids.append(cp_id)

    name_map = _get_display_names(counterpart_ids)

    summaries: list[ConversationSummary] = []
    for c in conv_claims.values():
        fi = found_map.get(str(c["found_item_id"]))
        if not fi:
            continue
        cp_id = str(fi["finder_id"]) if str(c["claimant_id"]) == uid else str(c["claimant_id"])
        last_msg_resp = (
            admin_client.table(Tables.MESSAGES)
            .select("body, created_at")
            .eq("claim_id", c["id"])
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        last_msg = last_msg_resp.data[0] if (last_msg_resp and last_msg_resp.data) else None
        summaries.append(
            ConversationSummary(
                claim_id=c["id"],
                found_item_id=c["found_item_id"],
                found_item_title=fi["title"],
                counterpart_name=name_map.get(cp_id, "Campus Member"),
                item_status=fi["status"],
                claim_status=c["status"],
                last_message=last_msg["body"] if last_msg else None,
                last_message_at=last_msg["created_at"] if last_msg else None,
            )
        )

    return summaries


@router.get("/conversations/{claim_id}/messages", response_model=list[MessageResponse])
async def list_messages(
    claim_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> list[MessageResponse]:
    """Fetch messages for an approved claim conversation."""
    _authorize_approved_claim(str(claim_id), current_user)
    admin_client = get_supabase_admin_client()
    uid = str(current_user["id"])

    resp = (
        admin_client.table(Tables.MESSAGES)
        .select("*")
        .eq("claim_id", str(claim_id))
        .order("created_at", desc=False)
        .limit(200)
        .execute()
    )
    rows = resp.data or []
    name_map = _get_display_names([str(r["sender_id"]) for r in rows])

    return [
        MessageResponse(
            id=r["id"],
            claim_id=r["claim_id"],
            sender_id=r["sender_id"],
            sender_name=name_map.get(str(r["sender_id"]), "Campus Member"),
            is_mine=str(r["sender_id"]) == uid,
            body=r["body"],
            is_read=bool(r.get("is_read", False)),
            created_at=r["created_at"],
        )
        for r in rows
    ]


@router.post(
    "/conversations/{claim_id}/messages",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def send_message(
    claim_id: UUID,
    payload: MessageCreateRequest,
    current_user: dict = Depends(get_current_user),
) -> MessageResponse:
    """Send an in-app message on an approved claim without exposing contact info."""
    claim, _finder_id, counterpart_id = _authorize_approved_claim(str(claim_id), current_user)
    admin_client = get_supabase_admin_client()
    uid = str(current_user["id"])

    resp = (
        admin_client.table(Tables.MESSAGES)
        .insert(
            {
                "college_id": claim["college_id"],
                "claim_id": str(claim_id),
                "sender_id": uid,
                "body": payload.body.strip(),
            }
        )
        .execute()
    )
    if not resp.data:
        raise AppError("Failed to send message.", status_code=status.HTTP_500_INTERNAL_SERVER_ERROR)
    created = resp.data[0]

    create_notification(
        user_id=counterpart_id,
        college_id=str(claim["college_id"]),
        notification_type="new_message",
        title="New secure message on FindIt",
        body=payload.body.strip()[:140],
        metadata={"claim_id": str(claim_id)},
    )

    return MessageResponse(
        id=created["id"],
        claim_id=created["claim_id"],
        sender_id=created["sender_id"],
        sender_name=current_user.get("full_name", "You"),
        is_mine=True,
        body=created["body"],
        is_read=bool(created.get("is_read", False)),
        created_at=created["created_at"],
    )
