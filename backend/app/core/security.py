"""Security helpers: answer hashing, normalization, and role dependencies."""

import hashlib
import hmac
import re
import secrets
import time
from typing import Callable

from fastapi import Depends, Header

from app.core.exceptions import ForbiddenError, UnauthorizedError
from app.database.supabase import get_supabase_admin_client, get_supabase_client


def normalize_answer(value: str) -> str:
    """Normalize a user-provided verification answer for comparison."""
    cleaned = value.strip().lower()
    cleaned = re.sub(r"[^a-z0-9\s]", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned


def hash_verification_answer(answer: str, salt: str | None = None) -> tuple[str, str]:
    """Hash a normalized verification answer using scrypt with a random per-answer salt."""
    actual_salt = salt or secrets.token_hex(16)
    normalized = normalize_answer(answer).encode("utf-8")
    derived = hashlib.scrypt(
        normalized,
        salt=actual_salt.encode("utf-8"),
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return derived.hex(), actual_salt


def verify_answer_hash(candidate: str, expected_hash: str, salt: str) -> bool:
    """Constant-time verification of a candidate answer against a stored scrypt hash."""
    candidate_hash, _ = hash_verification_answer(candidate, salt=salt)
    return hmac.compare_digest(candidate_hash, expected_hash)


_AUTH_CACHE: dict[str, tuple[float, dict]] = {}
_AUTH_CACHE_TTL_SECONDS = 120.0


def invalidate_user_auth_cache(user_id: str | None = None) -> None:
    """Immediately evict cached auth profiles after role/status/college changes."""
    if not user_id:
        _AUTH_CACHE.clear()
        return
    target = str(user_id)
    stale_keys = [k for k, (_exp, prof) in _AUTH_CACHE.items() if str(prof.get("id")) == target]
    for k in stale_keys:
        _AUTH_CACHE.pop(k, None)


async def get_current_user(authorization: str | None = Header(default=None)) -> dict:
    """Validate Supabase JWT Bearer token and return the authenticated user profile."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise UnauthorizedError("Missing or invalid Authorization Bearer token.")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise UnauthorizedError("Empty access token.")

    token_key = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = time.monotonic()
    cached = _AUTH_CACHE.get(token_key)
    if cached and cached[0] > now:
        return dict(cached[1])

    client = get_supabase_client()
    try:
        user_resp = client.auth.get_user(token)
        auth_user = getattr(user_resp, "user", None)
    except Exception as exc:
        raise UnauthorizedError("Invalid or expired session token.") from exc

    if not auth_user:
        raise UnauthorizedError("Invalid or expired session token.")

    admin_client = get_supabase_admin_client()
    profile_resp = (
        admin_client.table("users")
        .select(
            "id, email, full_name, role, college_id, student_id_code, department, email_verified, is_suspended, avatar_url"
        )
        .eq("id", str(auth_user.id))
        .maybe_single()
        .execute()
    )
    profile = profile_resp.data if profile_resp else None
    if not profile:
        raise UnauthorizedError("User profile not found.")
    if profile.get("is_suspended", False):
        raise ForbiddenError("Account has been suspended.")

    profile["student_id"] = profile.get("student_id_code")
    profile["is_verified"] = bool(profile.get("email_verified", False))
    profile["is_active"] = not bool(profile.get("is_suspended", False))
    if len(_AUTH_CACHE) > 256:
        _AUTH_CACHE.clear()
    _AUTH_CACHE[token_key] = (now + _AUTH_CACHE_TTL_SECONDS, dict(profile))
    return profile


def require_roles(*allowed_roles: str) -> Callable:
    """FastAPI dependency factory enforcing allowed user roles."""

    async def _role_checker(current_user: dict = Depends(get_current_user)) -> dict:
        if current_user.get("role") not in allowed_roles:
            raise ForbiddenError("Insufficient role permissions.")
        return current_user

    return _role_checker
