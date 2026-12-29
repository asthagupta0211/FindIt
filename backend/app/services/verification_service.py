"""Ownership verification service aligned with live Supabase DB (scrypt + cooldowns)."""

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


def is_item_manual_review_required(found_item_id: str) -> bool:
    """High-value manual review gate removed; review triggers only on 0 questions or max failed attempts."""
    return False


def get_question_prompts(found_item_id: str) -> list[dict]:
    """Return ONLY id, prompt, and order from private_verification_secrets.

    NEVER selects or returns answer_hash or answer_salt.
    """
    admin_client = get_supabase_admin_client()
    resp = (
        admin_client.table(Tables.ITEM_PRIVATE_DETAILS)
        .select("id, prompt_label, is_required, created_at")
        .eq("found_item_id", found_item_id)
        .eq("is_required", True)
        .order("created_at", desc=False)
        .execute()
    )
    return [
        {
            "id": r["id"],
            "prompt": r["prompt_label"],
            "question_order": idx,
        }
        for idx, r in enumerate(resp.data or [], start=1)
    ]


def check_claim_cooldown(claim: dict) -> None:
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
    settings = get_settings()
    admin_client = get_supabase_admin_client()
    max_attempts = int(claim.get("max_attempts") or settings.verification_max_attempts)

    if claim["status"] in (ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value):
        raise AppError("This claim has already been verified.", status_code=status.HTTP_400_BAD_REQUEST)
    if claim["status"] in (ClaimStatus.REJECTED.value, ClaimStatus.CANCELLED.value):
        raise AppError(
            f"Cannot verify a claim with status '{claim['status']}'.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    check_claim_cooldown(claim)

    # Fetch required hashed secrets directly from private_verification_secrets (service role only)
    secrets_resp = (
        admin_client.table(Tables.ITEM_PRIVATE_DETAILS)
        .select("id, answer_hash, answer_salt")
        .eq("found_item_id", claim["found_item_id"])
        .eq("is_required", True)
        .execute()
    )
    secrets_list = secrets_resp.data or []
    if not secrets_list:
        now_iso = datetime.now(timezone.utc).isoformat()
        admin_client.table(Tables.CLAIMS).update(
            {
                "status": ClaimStatus.VERIFIED.value,
                "requires_admin_review": False,
                "verified_at": now_iso,
            }
        ).eq("id", claim["id"]).execute()
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.CLAIM_PENDING.value}
        ).eq("id", claim["found_item_id"]).execute()
        return VerificationAttemptResult(
            passed=True,
            matched_count=0,
            total_questions=0,
            claim_status=ClaimStatus.VERIFIED.value,
            requires_admin_review=False,
            attempt_count=int(claim.get("attempt_count", 0)),
            max_attempts=max_attempts,
            cooldown_until=None,
            message="No verification questions were set for this item. Messaging and Pickup QR are now unlocked!",
        )

    existing_verified = (
        admin_client.table(Tables.CLAIMS)
        .select("id")
        .eq("found_item_id", claim["found_item_id"])
        .in_("status", [ClaimStatus.VERIFIED.value, ClaimStatus.COMPLETED.value])
        .neq("id", claim["id"])
        .limit(1)
        .execute()
    )
    if existing_verified.data:
        raise ForbiddenError("Another claim for this item has already been verified.")

    answer_map = {str(a.question_id): a.answer for a in answers}
    matched_count = 0
    question_results: dict[str, bool] = {}
    for secret in secrets_list:
        candidate = answer_map.get(str(secret["id"]), "")
        is_match = bool(
            candidate and verify_answer_hash(candidate, secret["answer_hash"], secret["answer_salt"])
        )
        question_results[str(secret["id"])] = is_match
        if is_match:
            matched_count += 1

    total_questions = len(secrets_list)
    all_matched = matched_count == total_questions and total_questions > 0
    score = round(matched_count / total_questions, 4) if total_questions else 0.0
    new_attempt_count = int(claim.get("attempt_count", 0)) + 1
    requires_admin = bool(claim.get("requires_admin_review")) or is_item_manual_review_required(
        str(claim["found_item_id"])
    )

    now = datetime.now(timezone.utc)
    cooldown_until: Optional[datetime] = None
    flagged_suspicious = False

    if all_matched:
        if requires_admin:
            new_status = ClaimStatus.UNDER_REVIEW.value
            verified_at = now.isoformat()
            msg = "Your answers matched! A campus administrator will complete final approval before messaging unlocks."
        else:
            new_status = ClaimStatus.VERIFIED.value
            verified_at = now.isoformat()
            msg = "Ownership verified! Secure in-app messaging is now unlocked."
    else:
        verified_at = None
        if new_attempt_count >= max_attempts:
            cooldown_until = now + timedelta(minutes=settings.verification_cooldown_minutes)
            new_status = ClaimStatus.UNDER_REVIEW.value
            requires_admin = True
            flagged_suspicious = True
            msg = (
                f"Matched {matched_count}/{total_questions}. Maximum attempts reached — "
                f"a {settings.verification_cooldown_minutes}-minute cooldown is active and the claim has been flagged for admin review."
            )
        else:
            new_status = ClaimStatus.PENDING_VERIFICATION.value
            remaining = max_attempts - new_attempt_count
            msg = f"Matched {matched_count}/{total_questions} answers. You have {remaining} attempt(s) remaining."

    admin_client.table(Tables.VERIFICATION_ATTEMPTS).insert(
        {
            "college_id": claim["college_id"],
            "claim_id": claim["id"],
            "claimant_id": claim["claimant_id"],
            "attempt_number": new_attempt_count,
            "passed": all_matched,
            "score": score,
            "question_results": question_results,
            "flagged_suspicious": flagged_suspicious,
            "ip_address": client_ip,
        }
    ).execute()

    update_payload: dict = {
        "attempt_count": new_attempt_count,
        "status": new_status,
        "requires_admin_review": requires_admin,
        "verification_score": score,
        "cooldown_until": cooldown_until.isoformat() if cooldown_until else None,
    }
    if verified_at:
        update_payload["verified_at"] = verified_at

    admin_client.table(Tables.CLAIMS).update(update_payload).eq("id", claim["id"]).execute()

    if new_status == ClaimStatus.VERIFIED.value:
        admin_client.table(Tables.FOUND_ITEMS).update(
            {"status": ItemStatus.CLAIM_PENDING.value}
        ).eq("id", claim["found_item_id"]).execute()

    return VerificationAttemptResult(
        passed=all_matched,
        matched_count=matched_count,
        total_questions=total_questions,
        claim_status=new_status,
        requires_admin_review=requires_admin,
        attempt_count=new_attempt_count,
        max_attempts=max_attempts,
        cooldown_until=cooldown_until,
        message=msg,
    )
