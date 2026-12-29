"""Authentication and college selection routes (aligned with live Supabase schema)."""

import time

from fastapi import APIRouter, Depends, status

from app.core.exceptions import AppError, ForbiddenError
from app.core.logging import get_logger
from app.core.security import get_current_user
from app.database.models import Tables, UserRole
from app.database.supabase import get_supabase_admin_client, get_supabase_client
from app.schemas.auth import (
    AuthSessionResponse,
    CollegeSummary,
    LoginRequest,
    RegisterRequest,
    UserProfileResponse,
)
from app.schemas.common import MessageResponse

logger = get_logger(__name__)
router = APIRouter(prefix="/auth", tags=["Authentication"])


def _map_user_profile(row: dict) -> UserProfileResponse:
    return UserProfileResponse(
        id=row["id"],
        email=row["email"],
        full_name=row["full_name"],
        role=row["role"],
        college_id=row.get("college_id"),
        student_id=row.get("student_id_code") or row.get("student_id"),
        department=row.get("department"),
        is_verified=bool(row.get("email_verified", row.get("is_verified", False))),
        is_active=not bool(row.get("is_suspended", False)),
    )


_COLLEGES_CACHE: tuple[float, list[CollegeSummary]] | None = None
_COLLEGES_CACHE_TTL_SECONDS = 60.0


def invalidate_colleges_cache() -> None:
    """Evict cached active colleges list after super admin changes."""
    global _COLLEGES_CACHE
    _COLLEGES_CACHE = None


@router.get("/colleges", response_model=list[CollegeSummary])
async def list_active_colleges() -> list[CollegeSummary]:
    """List active registered colleges for the registration selector (cached 60s)."""
    global _COLLEGES_CACHE
    now = time.monotonic()
    if _COLLEGES_CACHE and _COLLEGES_CACHE[0] > now:
        return _COLLEGES_CACHE[1]

    client = get_supabase_client()
    resp = (
        client.table(Tables.COLLEGES)
        .select("id, name, slug, email_domains, city, country")
        .eq("is_active", True)
        .order("name")
        .execute()
    )
    results: list[CollegeSummary] = []
    for row in resp.data or []:
        domains = row.get("email_domains") or []
        results.append(
            CollegeSummary(
                id=row["id"],
                name=row["name"],
                slug=row["slug"],
                domain=domains[0] if domains else None,
                city=row.get("city"),
                state=None,
                country=row.get("country") or "IN",
            )
        )
    _COLLEGES_CACHE = (now + _COLLEGES_CACHE_TTL_SECONDS, results)
    return results


@router.post(
    "/register",
    response_model=MessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_student(payload: RegisterRequest) -> MessageResponse:
    """Register a new student account scoped to an active college."""
    admin_client = get_supabase_admin_client()

    college_resp = (
        admin_client.table(Tables.COLLEGES)
        .select("id, name, email_domains, is_active")
        .eq("id", str(payload.college_id))
        .maybe_single()
        .execute()
    )
    college = college_resp.data if college_resp else None
    if not college or not college.get("is_active"):
        raise AppError("Selected college is not available.", status_code=status.HTTP_404_NOT_FOUND)

    # Auto-confirm when college has no restricted email_domains (e.g. demo campus)
    auto_confirm = len(college.get("email_domains") or []) == 0

    try:
        auth_resp = admin_client.auth.admin.create_user(
            {
                "email": payload.email,
                "password": payload.password,
                "email_confirm": auto_confirm,
                "user_metadata": {
                    "full_name": payload.full_name,
                    "college_id": str(payload.college_id),
                },
            }
        )
    except Exception as exc:
        logger.warning("Registration failed for %s: %s", payload.email, exc)
        raise AppError(
            "Unable to register account. The email may already be in use.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    auth_user = getattr(auth_resp, "user", None)
    if not auth_user:
        raise AppError("Account creation failed.", status_code=status.HTTP_500_INTERNAL_SERVER_ERROR)

    try:
        admin_client.table(Tables.USER_PROFILES).upsert(
            {
                "id": str(auth_user.id),
                "college_id": str(payload.college_id),
                "email": payload.email.lower(),
                "full_name": payload.full_name.strip(),
                "student_id_code": payload.student_id.strip() if payload.student_id else None,
                "department": payload.department.strip() if payload.department else None,
                "role": UserRole.STUDENT.value,
                "email_verified": auto_confirm,
                "is_suspended": False,
            },
            on_conflict="id",
        ).execute()
    except Exception as exc:
        logger.error("Profile creation failed for %s; rolling back auth user: %s", auth_user.id, exc)
        try:
            admin_client.auth.admin.delete_user(str(auth_user.id))
        except Exception:
            pass
        raise AppError(
            "Could not initialize user profile.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        ) from exc

    if auto_confirm:
        return MessageResponse(
            message="Account created and ready! You can sign in now."
        )
    return MessageResponse(
        message="Account created. Please verify your college email if required by your campus before signing in."
    )


@router.post("/login", response_model=AuthSessionResponse)
async def login(payload: LoginRequest) -> AuthSessionResponse:
    """Authenticate a user via Supabase Auth and return session tokens + profile."""
    client = get_supabase_client()
    try:
        auth_resp = client.auth.sign_in_with_password(
            {"email": payload.email, "password": payload.password}
        )
    except Exception as exc:
        raise AppError(
            "Invalid email or password.",
            status_code=status.HTTP_401_UNAUTHORIZED,
            code="invalid_credentials",
        ) from exc

    session = getattr(auth_resp, "session", None)
    auth_user = getattr(auth_resp, "user", None)
    if not session or not auth_user:
        raise AppError("Invalid email or password.", status_code=status.HTTP_401_UNAUTHORIZED)

    admin_client = get_supabase_admin_client()
    profile_resp = (
        admin_client.table(Tables.USER_PROFILES)
        .select(
            "id, email, full_name, role, college_id, student_id_code, department, email_verified, is_suspended"
        )
        .eq("id", str(auth_user.id))
        .maybe_single()
        .execute()
    )
    profile = profile_resp.data if profile_resp else None
    if not profile:
        raise AppError("User profile not found.", status_code=status.HTTP_404_NOT_FOUND)
    if profile.get("is_suspended", False):
        raise ForbiddenError("Account has been suspended.")

    return AuthSessionResponse(
        access_token=session.access_token,
        refresh_token=session.refresh_token,
        expires_in=session.expires_in,
        user=_map_user_profile(profile),
    )


@router.get("/me", response_model=UserProfileResponse)
async def get_me(current_user: dict = Depends(get_current_user)) -> UserProfileResponse:
    """Return the currently authenticated user's profile."""
    return _map_user_profile(current_user)
