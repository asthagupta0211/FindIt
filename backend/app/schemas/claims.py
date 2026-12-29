"""Pydantic schemas for claims and ownership verification (Phase 5)."""

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field


class VerificationQuestionPrompt(BaseModel):
    """Public question prompt shown to claimant. NEVER includes answer hashes or salts."""

    id: UUID
    prompt: str
    question_order: int = 1


class ClaimCreateRequest(BaseModel):
    found_item_id: UUID
    lost_item_id: Optional[UUID] = None
    match_id: Optional[UUID] = None
    statement: Optional[str] = Field(default=None, max_length=1000)


class VerificationAnswerInput(BaseModel):
    question_id: UUID
    answer: str = Field(..., min_length=1, max_length=160)


class VerifyClaimRequest(BaseModel):
    answers: list[VerificationAnswerInput] = Field(..., min_length=1, max_length=5)


class ClaimResponse(BaseModel):
    id: UUID
    college_id: UUID
    found_item_id: UUID
    found_item_title: Optional[str] = None
    lost_item_id: Optional[UUID] = None
    claimant_id: UUID
    match_id: Optional[UUID] = None
    status: str
    statement: Optional[str] = None
    requires_admin_review: bool = False
    attempt_count: int = 0
    max_attempts: int = 3
    cooldown_until: Optional[datetime] = None
    verified_at: Optional[datetime] = None
    questions: list[VerificationQuestionPrompt] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class VerificationAttemptResult(BaseModel):
    passed: bool
    matched_count: int
    total_questions: int
    claim_status: str
    requires_admin_review: bool
    attempt_count: int
    max_attempts: int
    cooldown_until: Optional[datetime] = None
    message: str


class HandoverCodeResponse(BaseModel):
    claim_id: UUID
    code: str
    qr_payload: str
    expires_note: str = "Valid until the item is marked returned."


class ConfirmHandoverRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=12)
