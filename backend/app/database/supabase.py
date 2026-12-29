"""Supabase client initialization helpers (kept strictly inside app/database)."""

from functools import lru_cache
from typing import Any

from supabase import Client, create_client

from app.core.config import get_settings
from app.core.exceptions import ServiceNotConfiguredError
from app.core.logging import get_logger

logger = get_logger(__name__)


@lru_cache
def _create_anon_client(url: str, anon_key: str) -> Client:
    return create_client(url, anon_key)


@lru_cache
def _create_admin_client(url: str, service_role_key: str) -> Client:
    return create_client(url, service_role_key)


def get_supabase_client() -> Client:
    """Return a cached Supabase client using the anon key."""
    settings = get_settings()
    if not settings.supabase_configured:
        raise ServiceNotConfiguredError(
            "Supabase",
            "Supabase credentials are missing. Set SUPABASE_URL and SUPABASE_ANON_KEY in backend/.env.",
        )
    return _create_anon_client(settings.supabase_url, settings.supabase_anon_key)


def get_supabase_admin_client() -> Client:
    """Return a cached Supabase client using the service-role key (backend only)."""
    settings = get_settings()
    if not settings.supabase_admin_configured:
        raise ServiceNotConfiguredError(
            "Supabase Admin",
            "Supabase service role key is missing. Set SUPABASE_SERVICE_ROLE_KEY in backend/.env.",
        )
    return _create_admin_client(settings.supabase_url, settings.supabase_service_role_key)


def check_supabase_health() -> dict[str, Any]:
    """Perform a lightweight non-destructive connectivity check against Supabase."""
    settings = get_settings()
    if not settings.supabase_configured:
        return {
            "configured": False,
            "connected": False,
            "detail": "SUPABASE_URL or SUPABASE_ANON_KEY not set.",
        }
    try:
        client = get_supabase_client()
        client.table("colleges").select("id").limit(1).execute()
        return {"configured": True, "connected": True, "detail": "OK"}
    except Exception as exc:
        logger.warning("Supabase health check failed: %s", exc)
        return {"configured": True, "connected": False, "detail": str(exc)}
