"""Claims and ownership verification API routes (aligned with live Supabase DB)."""

import hashlib
import hmac
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status

from app.core.config import get_settings
from app.core.exceptions import AppError, ForbiddenError
from app.core.security import get_current_user
from app.database.models import ClaimStatus, ItemStatus, Tables, UserRole
from app.database.supabase import get_supabase_admin_client
from app.schemas.claims import (
    ClaimCreateRequest,
    ClaimResponse,
    ConfirmHandoverRequest,
    HandoverCodeResponse,
    VerificationAttemptResult,
    VerificationQuestionPrompt,
    VerifyClaimRequest,
)
from app.services.notification_service import create_notification
from app.services.verification_service import (
    evaluate_claim_answers,
    get_question_prompts,
    is_item_manual_review_required,
)

router = APIRouter(prefix="/claims", tags=["Claims"])


def _hydrate_claim(claim: dict, include_questions: bool = True) -> ClaimResponse:
    settings = get_settings()
    admin_client = get_supabase_admin_client()
    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("title")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    found_title = found_resp.data.get("title") if (found_resp and found_resp.data) else None
    questions = (
        [VerificationQuestionPrompt(**q) for q in get_question_prompts(str(claim["found_item_id"]))]
        if include_questions
        else []
    )
    return ClaimResponse(
        id=claim["id"],
        college_id=claim["college_id"],
        found_item_id=claim["found_item_id"],
        found_item_title=found_title,
        lost_item_id=claim.get("lost_item_id"),
        claimant_id=claim["claimant_id"],
        match_id=claim.get("match_id"),
        status=claim["status"],
        statement=claim.get("admin_notes"),
        requires_admin_review=bool(claim.get("requires_admin_review", False)),
        attempt_count=int(claim.get("attempt_count", 0)),
        max_attempts=int(claim.get("max_attempts") or settings.verification_max_attempts),
        cooldown_until=claim.get("cooldown_until"),
        verified_at=claim.get("verified_at"),
        questions=questions,
        created_at=claim["created_at"],
        updated_at=claim["updated_at"],
    )


@router.post("", response_model=ClaimResponse, status_code=status.HTTP_201_CREATED)
async def create_claim(
    payload: ClaimCreateRequest,
    current_user: dict = Depends(get_current_user),
) -> ClaimResponse:
    admin_client = get_supabase_admin_client()
    user_id = str(current_user["id"])
    college_id = str(current_user.get("college_id") or "")

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("id, college_id, finder_id, status, is_high_value")
        .eq("id", str(payload.found_item_id))
        .maybe_single()
        .execute()
    )
    found_item = found_resp.data if found_resp else None
    if not found_item:
        raise AppError("Found item not found.", status_code=status.HTTP_404_NOT_FOUND)
    if str(found_item["college_id"]) != college_id:
        raise ForbiddenError("Cross-college claims are not allowed.")
    if str(found_item["finder_id"]) == user_id:
        raise AppError(
            "You cannot submit a claim on an item you reported as found.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if found_item["status"] in (ItemStatus.RETURNED.value, ItemStatus.CLOSED.value, ItemStatus.REMOVED.value):
        raise AppError("This item is no longer available for claims.", status_code=status.HTTP_400_BAD_REQUEST)

    existing = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .eq("found_item_id", str(payload.found_item_id))
        .eq("claimant_id", user_id)
        .maybe_single()
        .execute()
    )
    if existing and existing.data:
        return _hydrate_claim(existing.data, include_questions=True)

    prompts = get_question_prompts(str(payload.found_item_id))
    manual_review = (
        is_item_manual_review_required(str(payload.found_item_id))
        or bool(found_item.get("is_high_value"))
        or len(prompts) == 0
    )
    initial_status = (
        ClaimStatus.PENDING_VERIFICATION.value if prompts else ClaimStatus.UNDER_REVIEW.value
    )

    resp = (
        admin_client.table(Tables.CLAIMS)
        .insert(
            {
                "college_id": college_id,
                "found_item_id": str(payload.found_item_id),
                "lost_item_id": str(payload.lost_item_id) if payload.lost_item_id else None,
                "claimant_id": user_id,
                "match_id": str(payload.match_id) if payload.match_id else None,
                "status": initial_status,
                "requires_admin_review": manual_review,
                "max_attempts": get_settings().verification_max_attempts,
            }
        )
        .execute()
    )
    if not resp.data:
        raise AppError("Failed to create claim.", status_code=status.HTTP_500_INTERNAL_SERVER_ERROR)

    create_notification(
        user_id=str(found_item["finder_id"]),
        college_id=college_id,
        notification_type="claim_requested",
        title="New claim submitted on a found item",
        body="A student submitted a claim for an item you reported as found.",
        metadata={"claim_id": str(resp.data[0]["id"]), "found_item_id": str(payload.found_item_id)},
    )
    return _hydrate_claim(resp.data[0], include_questions=True)


@router.get("/my", response_model=list[ClaimResponse])
async def list_my_claims(
    current_user: dict = Depends(get_current_user),
) -> list[ClaimResponse]:
    admin_client = get_supabase_admin_client()
    user_id = str(current_user["id"])

    submitted_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .eq("claimant_id", user_id)
        .order("created_at", desc=True)
        .execute()
    )
    my_found = (
        admin_client.table(Tables.FOUND_ITEMS).select("id").eq("finder_id", user_id).execute()
    )
    found_ids = [str(f["id"]) for f in (my_found.data or [])]

    claim_map = {str(c["id"]): c for c in (submitted_resp.data or [])}
    if found_ids:
        incoming_resp = (
            admin_client.table(Tables.CLAIMS)
            .select("*")
            .in_("found_item_id", found_ids)
            .order("created_at", desc=True)
            .execute()
        )
        for c in incoming_resp.data or []:
            claim_map[str(c["id"])] = c

    sorted_claims = sorted(
        claim_map.values(), key=lambda x: str(x.get("created_at", "")), reverse=True
    )
    return [_hydrate_claim(c, include_questions=str(c["claimant_id"]) == user_id) for c in sorted_claims]


@router.post("/{claim_id}/verify", response_model=VerificationAttemptResult)
async def verify_claim(
    claim_id: UUID,
    payload: VerifyClaimRequest,
    request: Request,
    current_user: dict = Depends(get_current_user),
) -> VerificationAttemptResult:
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.CLAIMS)
        .select("*")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = resp.data if resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if str(claim["claimant_id"]) != str(current_user["id"]):
        raise ForbiddenError("Only the claimant can submit verification answers.")

    client_ip = request.client.host if request.client else None
    result = evaluate_claim_answers(claim=claim, answers=payload.answers, client_ip=client_ip)

    create_notification(
        user_id=str(claim["claimant_id"]),
        college_id=str(claim["college_id"]),
        notification_type="verification_result",
        title="Verification update",
        body=result.message,
        metadata={"claim_id": str(claim_id), "status": result.claim_status},
    )
    return result


@router.post("/{claim_id}/mark-returned")
async def mark_item_returned(
    claim_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, college_id, found_item_id, claimant_id, status")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if claim["status"] not in (ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value):
        raise AppError(
            "Only a verified claim can mark an item as returned.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("finder_id")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    finder_id = str(found_resp.data["finder_id"]) if (found_resp and found_resp.data) else ""
    uid = str(current_user["id"])
    role = current_user.get("role")
    is_admin = role == UserRole.SUPER_ADMIN.value or (
        role == UserRole.COLLEGE_ADMIN.value
        and str(current_user.get("college_id")) == str(claim["college_id"])
    )
    if uid not in (finder_id, str(claim["claimant_id"])) and not is_admin:
        raise ForbiddenError("You are not authorized to mark this item returned.")

    admin_client.table(Tables.FOUND_ITEMS).update(
        {"status": ItemStatus.RETURNED.value}
    ).eq("id", claim["found_item_id"]).execute()

    admin_client.table(Tables.CLAIMS).update(
        {
            "status": ClaimStatus.COMPLETED.value,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", str(claim_id)).execute()

    for recipient in {finder_id, str(claim["claimant_id"])}:
        if recipient:
            create_notification(
                user_id=recipient,
                college_id=str(claim["college_id"]),
                notification_type="item_returned",
                title="Item marked as returned",
                body="Thank you for helping recover a campus belonging on FindIt!",
                metadata={"claim_id": str(claim_id)},
            )
    return {"claim_id": str(claim_id), "item_status": ItemStatus.RETURNED.value}


def _derive_handover_code(claim_id: str, found_item_id: str, verified_at: str | None) -> str:
    """Derive a deterministic 6-digit zero-trust pickup code bound to claim verification."""
    settings = get_settings()
    msg = f"handover:{claim_id}:{found_item_id}:{verified_at or 'manual'}".encode("utf-8")
    digest = hmac.new(settings.secret_key.encode("utf-8"), msg, hashlib.sha256).digest()
    num = int.from_bytes(digest[:4], "big") % 1_000_000
    return f"{num:06d}"


@router.get("/{claim_id}/handover-code", response_model=HandoverCodeResponse)
async def get_handover_code(
    claim_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> HandoverCodeResponse:
    """Return the one-time 6-digit / QR handover code strictly to the verified claimant."""
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, found_item_id, claimant_id, status, verified_at")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if str(claim["claimant_id"]) != str(current_user["id"]):
        raise ForbiddenError("Only the verified owner can view the pickup handover code.")
    if claim["status"] != ClaimStatus.VERIFIED.value:
        raise AppError(
            "Handover code is only available while a claim is verified and awaiting pickup.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    code = _derive_handover_code(
        str(claim["id"]), str(claim["found_item_id"]), claim.get("verified_at")
    )
    return HandoverCodeResponse(
        claim_id=claim_id,
        code=code,
        qr_payload=f"FINDIT-HANDOVER:{claim_id}:{code}",
    )


@router.post("/{claim_id}/confirm-handover")
async def confirm_handover(
    claim_id: UUID,
    payload: ConfirmHandoverRequest,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    """Allow the finder (or admin) to verify the owner's 6-digit handover code and complete return."""
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, college_id, found_item_id, claimant_id, status, verified_at")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if claim["status"] != ClaimStatus.VERIFIED.value:
        raise AppError(
            "Only a verified claim awaiting pickup can confirm handover.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("finder_id")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    finder_id = str(found_resp.data["finder_id"]) if (found_resp and found_resp.data) else ""
    uid = str(current_user["id"])
    role = current_user.get("role")
    is_admin = role == UserRole.SUPER_ADMIN.value or (
        role == UserRole.COLLEGE_ADMIN.value
        and str(current_user.get("college_id")) == str(claim["college_id"])
    )
    if uid != finder_id and not is_admin:
        raise ForbiddenError("Only the finder or a campus administrator can confirm the handover code.")

    expected = _derive_handover_code(
        str(claim["id"]), str(claim["found_item_id"]), claim.get("verified_at")
    )
    candidate = payload.code.strip()
    if candidate.startswith("FINDIT-HANDOVER:"):
        candidate = candidate.split(":")[-1].strip()

    if not hmac.compare_digest(candidate, expected):
        raise AppError(
            "Invalid handover code. Ask the verified owner to show their current 6-digit pickup code.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_handover_code",
        )

    admin_client.table(Tables.FOUND_ITEMS).update(
        {"status": ItemStatus.RETURNED.value}
    ).eq("id", claim["found_item_id"]).execute()

    admin_client.table(Tables.CLAIMS).update(
        {
            "status": ClaimStatus.COMPLETED.value,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", str(claim_id)).execute()

    try:
        admin_client.table(Tables.AUDIT_LOGS).insert(
            {
                "college_id": claim["college_id"],
                "actor_id": uid,
                "action": "handover_verified_qr",
                "target_table": "claims",
                "target_id": str(claim_id),
                "details": {"found_item_id": str(claim["found_item_id"])},
            }
        ).execute()
    except Exception:
        pass

    for recipient in {finder_id, str(claim["claimant_id"])}:
        if recipient:
            create_notification(
                user_id=recipient,
                college_id=str(claim["college_id"]),
                notification_type="item_returned",
                title="Handover verified — item returned!",
                body="Pickup code matched and the item return is officially completed.",
                metadata={"claim_id": str(claim_id)},
            )

    return {"claim_id": str(claim_id), "status": ClaimStatus.COMPLETED.value, "item_status": ItemStatus.RETURNED.value}
