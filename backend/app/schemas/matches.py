"""Pydantic schemas for AI candidate matching (Phase 4)."""

from datetime import date, datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


MatchStatusUpdate = Literal["dismissed", "confirmed", "rejected"]


class MatchItemSummary(BaseModel):
    id: UUID
    title: str
    category: str
    color: Optional[str] = None
    brand: Optional[str] = None
    location: str
    item_date: Optional[date] = None
    status: str
    image_url: Optional[str] = None


class MatchCandidateResponse(BaseModel):
    id: UUID
    college_id: UUID
    lost_item_id: UUID
    found_item_id: UUID
    attribute_score: float
    visual_score: Optional[float] = None
    location_score: float
    temporal_score: float
    overall_score: float
    explanation: list[str] = Field(default_factory=list)
    status: str
    disclaimer: str = (
        "Similarity scores indicate potential candidates only and are NOT proof of ownership."
    )
    lost_item: Optional[MatchItemSummary] = None
    found_item: Optional[MatchItemSummary] = None
    created_at: Optional[datetime] = None


class RunMatchingResponse(BaseModel):
    item_id: UUID
    item_kind: Literal["lost", "found"]
    candidates_evaluated: int
    matches_saved: int
    matches: list[MatchCandidateResponse]
