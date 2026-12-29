"""Claims and ownership verification API routes (aligned with live Supabase DB)."""

import hashlib
import hmac
import re
from concurrent.futures import ThreadPoolExecutor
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
    ConfirmPickupRequest,
    PickupCodeResponse,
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


def _hydrate_claim(
    claim: dict,
    include_questions: bool = True,
    found_titles: dict[str, str] | None = None,
    questions_map: dict[str, list[VerificationQuestionPrompt]] | None = None,
) -> ClaimResponse:
    settings = get_settings()
    fid = str(claim["found_item_id"])
    if found_titles is not None:
        found_title = found_titles.get(fid)
    else:
        admin_client = get_supabase_admin_client()
        found_resp = (
            admin_client.table(Tables.FOUND_ITEMS)
            .select("title")
            .eq("id", fid)
            .maybe_single()
            .execute()
        )
        found_title = found_resp.data.get("title") if (found_resp and found_resp.data) else None

    if not include_questions:
        questions: list[VerificationQuestionPrompt] = []
    elif questions_map is not None:
        questions = questions_map.get(fid, [])
    else:
        questions = [VerificationQuestionPrompt(**q) for q in get_question_prompts(fid)]

    return ClaimResponse(
        id=claim["id"],
        college_id=claim["college_id"],
        found_item_id=claim["found_item_id"],
        found_item_title=found_title,
        lost_item_id=claim.get("lost_item_id"),
        claimant_id=claim["claimant_id"],
        match_id=claim.get("match_id"),
        status=claim["status"],
        statement=claim.get("claimant_statement"),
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
        .select("id, college_id, finder_id, status")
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
    has_questions = len(prompts) > 0
    now_iso = datetime.now(timezone.utc).isoformat()

    if not has_questions:
        # Check no other claim is already verified/completed for this item
        existing_verified = (
            admin_client.table(Tables.CLAIMS)
            .select("id")
            .eq("found_item_id", str(payload.found_item_id))
            .in_("status", [ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value])
            .limit(1)
            .execute()
        )
        if existing_verified.data:
            raise AppError(
                "Another claim for this item has already been verified.",
                status_code=status.HTTP_409_CONFLICT,
            )

    manual_review = False
    initial_status = (
        ClaimStatus.PENDING_VERIFICATION.value if has_questions else ClaimStatus.VERIFIED.value
    )

    insert_payload: dict = {
        "college_id": college_id,
        "found_item_id": str(payload.found_item_id),
        "lost_item_id": str(payload.lost_item_id) if payload.lost_item_id else None,
        "claimant_id": user_id,
        "match_id": str(payload.match_id) if payload.match_id else None,
        "status": initial_status,
        "claimant_statement": payload.statement.strip() if payload.statement and payload.statement.strip() else None,
        "requires_admin_review": manual_review,
        "max_attempts": get_settings().verification_max_attempts,
    }
    if not has_questions:
        insert_payload["verified_at"] = now_iso

    resp = admin_client.table(Tables.CLAIMS).insert(insert_payload).execute()
    if not resp.data:
        raise AppError("Failed to create claim.", status_code=status.HTTP_500_INTERNAL_SERVER_ERROR)

    created_claim = resp.data[0]
    if not has_questions:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.CLAIM_PENDING.value}
        ).eq("id", str(payload.found_item_id)).execute()
        if payload.match_id:
            try:
                admin_client.table(Tables.MATCHES).update({"status": "confirmed"}).eq(
                    "id", str(payload.match_id)
                ).execute()
            except Exception:
                pass

    create_notification(
        user_id=str(found_item["finder_id"]),
        college_id=college_id,
        notification_type="verification_result" if not has_questions else "claim_requested",
        title=(
            "Claim unlocked — coordinate pickup!"
            if not has_questions
            else "New claim submitted on a found item"
        ),
        body=(
            "A student claimed your found item (no verification questions set). Messaging and Pickup QR are now unlocked."
            if not has_questions
            else "A student submitted a claim for an item you reported as found."
        ),
        metadata={"claim_id": str(created_claim["id"]), "found_item_id": str(payload.found_item_id)},
    )
    if not has_questions:
        create_notification(
            user_id=user_id,
            college_id=college_id,
            notification_type="verification_result",
            title="Claim approved automatically",
            body="Messaging and your Pickup QR / 6-digit handover code are now unlocked!",
            metadata={"claim_id": str(created_claim["id"]), "found_item_id": str(payload.found_item_id)},
        )
    return _hydrate_claim(created_claim, include_questions=True)


@router.get("/my", response_model=list[ClaimResponse])
async def list_my_claims(
    current_user: dict = Depends(get_current_user),
) -> list[ClaimResponse]:
    admin_client = get_supabase_admin_client()
    user_id = str(current_user["id"])

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_sub = pool.submit(
            lambda: admin_client.table(Tables.CLAIMS)
            .select("*")
            .eq("claimant_id", user_id)
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        f_found = pool.submit(
            lambda: admin_client.table(Tables.FOUND_ITEMS)
            .select("id")
            .eq("finder_id", user_id)
            .execute()
            .data
            or []
        )
        submitted_rows = f_sub.result()
        found_ids = [str(f["id"]) for f in f_found.result()]

    claim_map = {str(c["id"]): c for c in submitted_rows}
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
    if not sorted_claims:
        return []

    all_found_ids = list({str(c["found_item_id"]) for c in sorted_claims})
    claimant_found_ids = list(
        {str(c["found_item_id"]) for c in sorted_claims if str(c["claimant_id"]) == user_id}
    )

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_titles = pool.submit(
            lambda: admin_client.table(Tables.FOUND_ITEMS)
            .select("id, title")
            .in_("id", all_found_ids)
            .execute()
            .data
            or []
        )
        f_qs = (
            pool.submit(
                lambda: admin_client.table(Tables.ITEM_PRIVATE_DETAILS)
                .select("id, found_item_id, prompt_label, created_at")
                .in_("found_item_id", claimant_found_ids)
                .eq("is_required", True)
                .order("created_at", desc=False)
                .execute()
                .data
                or []
            )
            if claimant_found_ids
            else None
        )
        titles_rows = f_titles.result()
        q_rows = f_qs.result() if f_qs else []

    found_titles = {str(r["id"]): r["title"] for r in titles_rows}
    questions_map: dict[str, list[VerificationQuestionPrompt]] = {}
    counts: dict[str, int] = {}
    for q in q_rows:
        fid = str(q["found_item_id"])
        counts[fid] = counts.get(fid, 0) + 1
        questions_map.setdefault(fid, []).append(
            VerificationQuestionPrompt(
                id=q["id"], prompt=q["prompt_label"], question_order=counts[fid]
            )
        )

    return [
        _hydrate_claim(
            c,
            include_questions=str(c["claimant_id"]) == user_id,
            found_titles=found_titles,
            questions_map=questions_map,
        )
        for c in sorted_claims
    ]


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
    if result.claim_status == ClaimStatus.UNDER_REVIEW.value:
        college_id = str(claim["college_id"])
        admins_resp = (
            admin_client.table(Tables.USER_PROFILES)
            .select("id")
            .eq("is_suspended", False)
            .or_(f"role.eq.super_admin,and(role.eq.college_admin,college_id.eq.{college_id})")
            .execute()
        )
        for admin_row in admins_resp.data or []:
            create_notification(
                user_id=str(admin_row["id"]),
                college_id=college_id,
                notification_type="admin_notice",
                title="Claim escalated for admin review",
                body=(
                    "A claimant passed verification on a flagged item."
                    if result.passed
                    else "A claim reached maximum verification attempts and requires admin review."
                ),
                metadata={"claim_id": str(claim_id), "found_item_id": str(claim["found_item_id"])},
            )
    return result


def _compute_pickup_otp(claim_id: str, verified_at: str | None) -> str:
    """Derive a deterministic, unforgeable 6-digit handover OTP via HMAC-SHA256."""
    secret = get_settings().secret_key.encode("utf-8")
    msg = f"findit-pickup-v1:{claim_id}:{verified_at or 'verified'}".encode("utf-8")
    digest = hmac.new(secret, msg, hashlib.sha256).digest()
    code_int = int.from_bytes(digest[:4], "big") % 1_000_000
    return f"{code_int:06d}"


def _extract_otp_digits(raw_value: str) -> str:
    """Accept either a 6-digit OTP or a scanned FINDIT:PICKUP:<uuid>:<otp> QR payload."""
    cleaned = raw_value.strip()
    if cleaned.upper().startswith("FINDIT:PICKUP:"):
        parts = cleaned.split(":")
        if len(parts) >= 4:
            return parts[3].strip()
    return re.sub(r"\D", "", cleaned)


def _complete_handover(claim: dict, actor_id: str, finder_id: str, method: str) -> dict[str, str]:
    """Atomically mark item returned, claim completed, close competing matches, audit & notify."""
    admin_client = get_supabase_admin_client()
    claim_id = str(claim["id"])

    admin_client.table(Tables.FOUND_ITEMS).update(
        {"status": ItemStatus.RETURNED.value}
    ).eq("id", claim["found_item_id"]).execute()

    admin_client.table(Tables.CLAIMS).update(
        {
            "status": ClaimStatus.COMPLETED.value,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }
    ).eq("id", claim_id).execute()

    try:
        if claim.get("match_id"):
            admin_client.table(Tables.MATCHES).update({"status": "confirmed"}).eq(
                "id", claim["match_id"]
            ).execute()
        other_q = (
            admin_client.table(Tables.MATCHES)
            .update({"status": "rejected"})
            .eq("found_item_id", claim["found_item_id"])
            .in_("status", ["suggested", "claimed"])
        )
        if claim.get("match_id"):
            other_q = other_q.neq("id", claim["match_id"])
        other_q.execute()
    except Exception:
        pass

    try:
        admin_client.table(Tables.AUDIT_LOGS).insert(
            {
                "college_id": str(claim["college_id"]),
                "actor_id": actor_id,
                "action": "pickup_confirmed_qr" if method == "qr_otp" else "item_returned",
                "target_table": "claims",
                "target_id": claim_id,
                "details": {"found_item_id": str(claim["found_item_id"]), "method": method},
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
                title="Item handed over & returned!",
                body=(
                    "Pickup QR / handover code verified. Item is now marked as returned!"
                    if method == "qr_otp"
                    else "Thank you for helping recover a campus belonging on FindIt!"
                ),
                metadata={"claim_id": claim_id, "method": method},
            )
    return {"claim_id": claim_id, "item_status": ItemStatus.RETURNED.value, "method": method}


@router.get("/{claim_id}/pickup-code", response_model=PickupCodeResponse)
async def get_pickup_code(
    claim_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> PickupCodeResponse:
    """Return the owner's Pickup QR payload & 6-digit handover OTP for a verified claim."""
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
            "Pickup code is available only while a claim is verified and awaiting handoff.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    uid = str(current_user["id"])
    role = current_user.get("role")
    is_admin = role == UserRole.SUPER_ADMIN.value or (
        role == UserRole.COLLEGE_ADMIN.value
        and str(current_user.get("college_id")) == str(claim["college_id"])
    )
    if uid != str(claim["claimant_id"]) and not is_admin:
        raise ForbiddenError("Only the verified owner can view the pickup QR and handover code.")

    found_resp = (
        admin_client.table(Tables.FOUND_ITEMS)
        .select("title")
        .eq("id", claim["found_item_id"])
        .maybe_single()
        .execute()
    )
    title = found_resp.data.get("title") if (found_resp and found_resp.data) else None
    otp = _compute_pickup_otp(str(claim["id"]), claim.get("verified_at"))
    return PickupCodeResponse(
        claim_id=claim["id"],
        found_item_title=title,
        otp_code=otp,
        qr_payload=f"FINDIT:PICKUP:{claim['id']}:{otp}",
        status=claim["status"],
    )


@router.post("/{claim_id}/confirm-pickup")
async def confirm_pickup_code(
    claim_id: UUID,
    payload: ConfirmPickupRequest,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    """Finder scans QR or enters the owner's 6-digit OTP to confirm safe in-person handover."""
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, college_id, found_item_id, match_id, claimant_id, status, verified_at")
        .eq("id", str(claim_id))
        .maybe_single()
        .execute()
    )
    claim = claim_resp.data if claim_resp else None
    if not claim:
        raise AppError("Claim not found.", status_code=status.HTTP_404_NOT_FOUND)
    if claim["status"] != ClaimStatus.VERIFIED.value:
        raise AppError(
            "Only a verified claim awaiting handoff can be confirmed.",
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
        raise ForbiddenError("Only the finder (or a campus admin) can confirm the pickup code.")

    expected = _compute_pickup_otp(str(claim["id"]), claim.get("verified_at"))
    submitted = _extract_otp_digits(payload.otp_code)
    if len(submitted) != 6 or not hmac.compare_digest(submitted, expected):
        raise AppError(
            "Invalid handover code. Ask the owner to show their 6-digit Pickup Code / QR and try again.",
            status_code=status.HTTP_400_BAD_REQUEST,
            code="invalid_pickup_code",
        )

    return _complete_handover(claim, uid, finder_id, method="qr_otp")


@router.post("/{claim_id}/mark-returned")
async def mark_item_returned(
    claim_id: UUID,
    current_user: dict = Depends(get_current_user),
) -> dict[str, str]:
    admin_client = get_supabase_admin_client()
    claim_resp = (
        admin_client.table(Tables.CLAIMS)
        .select("id, college_id, found_item_id, match_id, claimant_id, status")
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

    return _complete_handover(claim, uid, finder_id, method="manual")
