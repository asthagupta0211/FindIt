"""Pydantic schemas for notifications and gated in-app messaging (Phase 6)."""

from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class NotificationResponse(BaseModel):
    id: UUID
    college_id: Optional[UUID] = None
    user_id: UUID
    type: str
    title: str
    body: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    is_read: bool = False
    created_at: datetime


class MessageCreateRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=2000)


class MessageResponse(BaseModel):
    id: UUID
    claim_id: UUID
    sender_id: UUID
    sender_name: str
    is_mine: bool = False
    body: str
    is_read: bool = False
    created_at: datetime


class ConversationSummary(BaseModel):
    """Privacy-safe conversation summary (NEVER exposes email or phone)."""

    claim_id: UUID
    found_item_id: UUID
    found_item_title: str
    counterpart_name: str
    is_claimant: bool = False
    item_status: str
    claim_status: str
    last_message: Optional[str] = None
    last_message_at: Optional[datetime] = None
