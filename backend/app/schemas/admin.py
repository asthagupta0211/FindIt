"""Pydantic schemas for college admin and super admin operations (Phase 7)."""

from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


class AdminOverviewStats(BaseModel):
    scope: str
    users_count: int = 0
    lost_items_count: int = 0
    found_items_count: int = 0
    claims_under_review_count: int = 0
    returned_items_count: int = 0


class ClaimReviewItem(BaseModel):
    id: UUID
    college_id: UUID
    found_item_id: UUID
    found_item_title: Optional[str] = None
    claimant_id: UUID
    claimant_name: Optional[str] = None
    status: str
    statement: Optional[str] = None
    attempt_count: int = 0
    requires_admin_review: bool = False
    created_at: datetime


class ClaimDecisionRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    review_notes: Optional[str] = Field(default=None, max_length=500)


class AuditLogResponse(BaseModel):
    id: UUID
    college_id: Optional[UUID] = None
    actor_id: Optional[UUID] = None
    action: str
    entity_type: str
    entity_id: Optional[UUID] = None
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class CollegeCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    slug: str = Field(..., min_length=2, max_length=80, pattern=r"^[a-z0-9-]+$")
    domain: Optional[str] = Field(default=None, max_length=120)
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    country: str = Field(default="India", max_length=80)


class CollegeAdminResponse(BaseModel):
    id: UUID
    name: str
    slug: str
    domain: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    country: str
    is_active: bool
    created_at: datetime
