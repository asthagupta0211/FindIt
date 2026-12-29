"""Domain enums and table constants aligned with the live Supabase schema."""

from enum import Enum


class UserRole(str, Enum):
    STUDENT = "student"
    COLLEGE_ADMIN = "college_admin"
    SUPER_ADMIN = "super_admin"


class ItemStatus(str, Enum):
    DRAFT = "draft"
    OPEN = "open"
    MATCHED = "matched"
    CLAIM_PENDING = "claim_pending"
    RETURNED = "returned"
    CLOSED = "closed"
    REMOVED = "removed"


class ClaimStatus(str, Enum):
    PENDING_VERIFICATION = "pending_verification"
    UNDER_REVIEW = "under_review"
    VERIFIED = "verified"
    REJECTED = "rejected"
    CANCELLED = "cancelled"
    COMPLETED = "completed"


class MatchStatus(str, Enum):
    SUGGESTED = "suggested"
    DISMISSED = "dismissed"
    CLAIMED = "claimed"
    CONFIRMED = "confirmed"
    REJECTED = "rejected"


class Tables:
    COLLEGES = "colleges"
    USER_PROFILES = "users"
    LOST_ITEMS = "lost_items"
    FOUND_ITEMS = "found_items"
    ITEM_PRIVATE_DETAILS = "private_verification_secrets"
    ITEM_FEATURES = "item_features"
    ITEM_EMBEDDINGS = "item_embeddings"
    MATCHES = "matches"
    CLAIMS = "claims"
    VERIFICATION_QUESTIONS = "verification_questions"
    VERIFICATION_ATTEMPTS = "verification_attempts"
    MESSAGES = "messages"
    NOTIFICATIONS = "notifications"
    AUDIT_LOGS = "audit_logs"
