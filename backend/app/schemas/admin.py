"""Pydantic schemas for college admin and super admin operations (Phase 7)."""

from datetime import datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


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
    college_name: Optional[str] = None
    found_item_id: UUID
    found_item_title: Optional[str] = None
    found_item_status: Optional[str] = None
    claimant_id: UUID
    claimant_name: Optional[str] = None
    status: str
    statement: Optional[str] = None
    review_notes: Optional[str] = None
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
    actor_name: Optional[str] = None
    action: str
    entity_type: str
    entity_id: Optional[UUID] = None
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class AdminUserItem(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: Literal["student", "college_admin", "super_admin"]
    college_id: Optional[UUID] = None
    college_name: Optional[str] = None
    student_id: Optional[str] = None
    department: Optional[str] = None
    email_verified: bool = False
    is_suspended: bool = False
    created_at: Optional[datetime] = None


class UserRoleUpdateRequest(BaseModel):
    role: Literal["student", "college_admin", "super_admin"]
    college_id: Optional[UUID] = None


class UserStatusUpdateRequest(BaseModel):
    is_suspended: bool


class AdminItemModerationRow(BaseModel):
    id: UUID
    kind: Literal["lost", "found"]
    college_id: UUID
    college_name: Optional[str] = None
    reporter_id: UUID
    reporter_name: Optional[str] = None
    title: str
    category: str
    location: Optional[str] = None
    status: str
    created_at: datetime


class AdminItemStatusUpdateRequest(BaseModel):
    status: Literal["draft", "open", "matched", "claim_pending", "returned", "closed", "removed"]
    reason: Optional[str] = Field(default=None, max_length=400)


class CollegeCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    slug: str = Field(..., min_length=2, max_length=80, pattern=r"^[a-z0-9-]+$")
    domain: Optional[str] = Field(default=None, max_length=120)
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    country: str = Field(default="IN", max_length=80)
    # Optional: create initial College Admin account at the same time
    admin_name: Optional[str] = Field(default=None, max_length=120)
    admin_email: Optional[EmailStr] = None
    admin_password: Optional[str] = Field(default=None, min_length=8, max_length=128)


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
    admin_email: Optional[str] = None
    admin_created: bool = False


class AdminBootstrapResponse(BaseModel):
    stats: AdminOverviewStats
    queue: list[ClaimReviewItem] = Field(default_factory=list)
    users: list[AdminUserItem] = Field(default_factory=list)
    items: list[AdminItemModerationRow] = Field(default_factory=list)
    logs: list[AuditLogResponse] = Field(default_factory=list)
    colleges: list[CollegeAdminResponse] = Field(default_factory=list)
