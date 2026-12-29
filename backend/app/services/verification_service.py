"""Ownership verification service with scrypt validation and cooldown enforcement (Phase 5)."""

import hashlib
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import status

from app.core.config import get_settings
from app.core.exceptions import AppError, ForbiddenError
from app.core.security import verify_answer_hash
from app.database.models import ClaimStatus, ItemStatus, Tables
from app.database.supabase import get_supabase_admin_client
from app.schemas.claims import VerificationAnswerInput, VerificationAttemptResult


def _parse_iso_dt(value: str | datetime | None) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _hash_ip(ip_address: str | None) -> Optional[str]:
    if not ip_address:
        return None
    settings = get_settings()
    raw = f"{settings.secret_key}:{ip_address}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:32]


def is_item_manual_review_required(found_item_id: str) -> bool:
    """Check whether a found item requires manual administrator review."""
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.ITEM_PRIVATE_DETAILS)
        .select("is_high_value, requires_manual_review")
        .eq("found_item_id", found_item_id)
        .maybe_single()
        .execute()
    )
    if resp and resp.data:
        return bool(resp.data.get("is_high_value") or resp.data.get("requires_manual_review"))
    return False


def get_question_prompts(found_item_id: str) -> list[dict]:
    """Return ONLY question id, prompt, and order (NEVER answer_hash or answer_salt)."""
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.VERIFICATION_QUESTIONS)
        .select("id, prompt, question_order")
        .eq("found_item_id", found_item_id)
        .order("question_order", desc=False)
        .execute()
    )
    return resp.data or []


def check_claim_cooldown(claim: dict) -> None:
    """Raise HTTP 429 if the claimant is currently in a verification cooldown window."""
    cooldown_until = _parse_iso_dt(claim.get("cooldown_until"))
    now = datetime.now(timezone.utc)
    if cooldown_until and cooldown_until > now:
        remaining_mins = max(1, int((cooldown_until - now).total_seconds() // 60) + 1)
        raise AppError(
            f"Too many failed verification attempts. Please wait about {remaining_mins} minute(s) before trying again.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="verification_cooldown",
        )


def evaluate_claim_answers(
    claim: dict,
    answers: list[VerificationAnswerInput],
    client_ip: str | None = None,
) -> VerificationAttemptResult:
    """Validate submitted answers against salted scrypt hashes on the backend."""
    settings = get_settings()
    admin_client = get_supabase_admin_client()

    if claim["status"] == ClaimStatus.APPROVED.value:
        raise AppError("This claim has already been approved.", status_code=status.HTTP_400_BAD_REQUEST)
    if claim["status"] in (ClaimStatus.REJECTED.value, ClaimStatus.WITHDRAWN.value):
        raise AppError(
            f"Cannot verify a claim with status '{claim['status']}'.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    check_claim_cooldown(claim)

    # Fetch stored hashed questions (service role only)
    q_resp = (
        admin_client.table(Tables.VERIFICATION_QUESTIONS)
        .select("id, answer_hash, answer_salt")
        .eq("found_item_id", claim["found_item_id"])
        .execute()
    )
    stored_questions = q_resp.data or []
    if not stored_questions:
        # No automated questions — route directly to manual admin review
        admin_client.table(Tables.CLAIMS).update(
            {"status": ClaimStatus.UNDER_REVIEW.value, "requires_admin_review": True}
        ).eq("id", claim["id"]).execute()
        return VerificationAttemptResult(
            passed=False,
            matched_count=0,
            total_questions=0,
            claim_status=ClaimStatus.UNDER_REVIEW.value,
            requires_admin_review=True,
            attempt_count=int(claim.get("attempt_count", 0)),
            max_attempts=settings.verification_max_attempts,
            cooldown_until=None,
            message="No automated verification questions exist for this item. Your claim has been queued for administrator review.",
        )

    # Guard against approving if another claim is already approved for this item
    existing_approved = (
        admin_client.table(Tables.CLAIMS)
        .select("id")
        .eq("found_item_id", claim["found_item_id"])
        .eq("status", ClaimStatus.APPROVED.value)
        .neq("id", claim["id"])
        .limit(1)
        .execute()
    )
    if existing_approved.data:
        raise ForbiddenError("Another claim for this item has already been approved.")

    answer_map = {str(a.question_id): a.answer for a in answers}
    matched_count = 0
    for q in stored_questions:
        candidate = answer_map.get(str(q["id"]), "")
        if candidate and verify_answer_hash(candidate, q["answer_hash"], q["answer_salt"]):
            matched_count += 1

    total_questions = len(stored_questions)
    all_matched = matched_count == total_questions
    new_attempt_count = int(claim.get("attempt_count", 0)) + 1
    requires_admin = bool(claim.get("requires_admin_review")) or is_item_manual_review_required(
        str(claim["found_item_id"])
    )

    now = datetime.now(timezone.utc)
    cooldown_until: Optional[datetime] = None

    if all_matched:
        if requires_admin:
            new_status = ClaimStatus.UNDER_REVIEW.value
            verified_at = now.isoformat()
            msg = (
                "Your answers matched! Because this is a high-value or flagged item, "
                "a college administrator will complete final approval before messaging unlocks."
            )
        else:
            new_status = ClaimStatus.APPROVED.value
            verified_at = now.isoformat()
            msg = "Ownership verified! Secure in-app messaging is now unlocked."
    else:
        verified_at = None
        if new_attempt_count >= settings.verification_max_attempts:
            cooldown_until = now + timedelta(minutes=settings.verification_cooldown_minutes)
            new_status = ClaimStatus.UNDER_REVIEW.value
            requires_admin = True
            msg = (
                f"Matched {matched_count}/{total_questions}. Maximum attempts reached — "
                f"a {settings.verification_cooldown_minutes}-minute cooldown is active and the claim has been flagged for admin review."
            )
        else:
            new_status = ClaimStatus.VERIFICATION_REQUIRED.value
            remaining = settings.verification_max_attempts - new_attempt_count
            msg = f"Matched {matched_count}/{total_questions} answers. You have {remaining} attempt(s) remaining."

    # Record attempt row
    admin_client.table(Tables.VERIFICATION_ATTEMPTS).insert(
        {
            "college_id": claim["college_id"],
            "claim_id": claim["id"],
            "claimant_id": claim["claimant_id"],
            "passed": all_matched,
            "matched_count": matched_count,
            "total_questions": total_questions,
            "ip_hash": _hash_ip(client_ip),
        }
    ).execute()

    update_payload: dict = {
        "attempt_count": new_attempt_count,
        "status": new_status,
        "requires_admin_review": requires_admin,
        "cooldown_until": cooldown_until.isoformat() if cooldown_until else None,
    }
    if verified_at:
        update_payload["verified_at"] = verified_at

    admin_client.table(Tables.CLAIMS).update(update_payload).eq("id", claim["id"]).execute()

    if new_status == ClaimStatus.APPROVED.value:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.VERIFIED.value}
        ).eq("id", claim["found_item_id"]).execute()

    return VerificationAttemptResult(
        passed=all_matched,
        matched_count=matched_count,
        total_questions=total_questions,
        claim_status=new_status,
        requires_admin_review=requires_admin,
        attempt_count=new_attempt_count,
        max_attempts=settings.verification_max_attempts,
        cooldown_until=cooldown_until,
        message=msg,
    )
