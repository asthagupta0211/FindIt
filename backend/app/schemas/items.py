"""Pydantic schemas for lost and found item reporting (Phase 2)."""

from datetime import date, datetime
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field


ContactPreference = Literal["in_app_only", "campus_desk"]
ValueTier = Literal["low", "standard", "high"]


class ExtractedItemAttributes(BaseModel):
    model_name: str
    category: str = "unknown"
    title_suggestion: Optional[str] = None
    colors: list[str] = Field(default_factory=list)
    brand: str = "unknown"
    shape: str = "unknown"
    material: str = "unknown"
    visible_text: str = "unknown"
    distinguishing_marks: list[str] = Field(default_factory=list)
    summary: Optional[str] = None
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    raw_attributes: dict[str, Any] = Field(default_factory=dict)


class ImageUploadResponse(BaseModel):
    image_path: str
    signed_url: Optional[str] = None
    content_type: str
    size_bytes: int


class VerificationQuestionInput(BaseModel):
    prompt: str = Field(..., min_length=5, max_length=240)
    answer: str = Field(..., min_length=1, max_length=160)


class FoundItemCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    category: str = Field(default="unknown", min_length=2, max_length=60)
    color: Optional[str] = Field(default=None, max_length=60)
    brand: Optional[str] = Field(default=None, max_length=80)
    material: Optional[str] = Field(default=None, max_length=80)
    shape: Optional[str] = Field(default=None, max_length=80)
    description: Optional[str] = Field(default=None, max_length=1000)
    found_location: str = Field(..., min_length=2, max_length=160)
    found_date: date
    found_time_approx: Optional[str] = Field(default=None, max_length=60)
    contact_preference: ContactPreference = "in_app_only"
    estimated_value_tier: ValueTier = "standard"
    image_path: Optional[str] = Field(default=None, max_length=400)
    ai_features: Optional[ExtractedItemAttributes] = None

    # Strictly stored in item_private_details (never returned publicly)
    private_notes: Optional[str] = Field(default=None, max_length=1000)
    is_high_value: bool = False

    # Optional private Q&A — answers are hashed immediately with scrypt
    verification_questions: list[VerificationQuestionInput] = Field(
        default_factory=list, max_length=5
    )

    # Optional user-verified attributes returned by Gemma 4 analysis
    ai_features: Optional[ExtractedItemAttributes] = None


class LostItemCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    category: str = Field(default="unknown", min_length=2, max_length=60)
    color: Optional[str] = Field(default=None, max_length=60)
    brand: Optional[str] = Field(default=None, max_length=80)
    distinctive_features: Optional[str] = Field(default=None, max_length=600)
    description: Optional[str] = Field(default=None, max_length=1000)
    last_known_location: str = Field(..., min_length=2, max_length=160)
    lost_date: Optional[date] = None
    lost_time_approx: Optional[str] = Field(default=None, max_length=60)
    estimated_value_tier: ValueTier = "standard"
    image_path: Optional[str] = Field(default=None, max_length=400)
    ai_features: Optional[ExtractedItemAttributes] = None


class FoundItemResponse(BaseModel):
    id: UUID
    college_id: UUID
    finder_id: UUID
    title: str
    description: Optional[str] = None
    category: str
    color: Optional[str] = None
    brand: Optional[str] = None
    material: Optional[str] = None
    shape: Optional[str] = None
    found_location: str
    found_date: date
    found_time_approx: Optional[str] = None
    contact_preference: str
    image_path: Optional[str] = None
    image_url: Optional[str] = None
    status: str
    estimated_value_tier: str
    ai_analyzed: bool = False
    created_at: datetime
    updated_at: datetime


class LostItemResponse(BaseModel):
    id: UUID
    college_id: UUID
    owner_id: UUID
    title: str
    description: Optional[str] = None
    category: str
    color: Optional[str] = None
    brand: Optional[str] = None
    distinctive_features: Optional[str] = None
    last_known_location: str
    lost_date: Optional[date] = None
    lost_time_approx: Optional[str] = None
    image_path: Optional[str] = None
    image_url: Optional[str] = None
    status: str
    estimated_value_tier: str
    ai_analyzed: bool = False
    created_at: datetime
    updated_at: datetime


class MyItemsResponse(BaseModel):
    found_items: list[FoundItemResponse]
    lost_items: list[LostItemResponse]


class SuggestQuestionsRequest(BaseModel):
    title: str = Field(default="item", max_length=120)
    category: str = Field(default="unknown", max_length=60)
    public_description: Optional[str] = Field(default=None, max_length=1000)
    private_notes: str = Field(..., min_length=5, max_length=1000)


class SuggestedQuestion(BaseModel):
    prompt: str
    answer: str


class SuggestQuestionsResponse(BaseModel):
    model_name: str
    questions: list[SuggestedQuestion]
