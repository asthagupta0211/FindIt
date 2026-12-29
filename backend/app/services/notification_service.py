"""In-app notification dispatch service (Phase 6)."""

from typing import Any, Optional

from app.core.logging import get_logger
from app.database.models import Tables
from app.database.supabase import get_supabase_admin_client

logger = get_logger(__name__)


def create_notification(
    user_id: str,
    notification_type: str,
    title: str,
    body: str,
    college_id: Optional[str] = None,
    metadata: Optional[dict[str, Any]] = None,
) -> None:
    """Best-effort insert of an in-app notification row."""
    try:
        admin_client = get_supabase_admin_client()
        admin_client.table(Tables.NOTIFICATIONS).insert(
            {
                "college_id": college_id,
                "user_id": user_id,
                "type": notification_type,
                "title": title,
                "body": body,
                "metadata": metadata or {},
                "is_read": False,
            }
        ).execute()
    except Exception as exc:
        logger.warning("Failed to create notification for user %s: %s", user_id, exc)
