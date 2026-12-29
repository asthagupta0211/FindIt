"""Domain enums and lightweight database table constants."""

from enum import Enum


class UserRole(str, Enum):
    STUDENT = "student"
    COLLEGE_ADMIN = "college_admin"
    SUPER_ADMIN = "super_admin"


class ItemStatus(str, Enum):
    OPEN = "open"
    MATCHED = "matched"
    CLAIM_PENDING = "claim_pending"
    VERIFIED = "verified"
    RETURNED = "returned"
    ARCHIVED = "archived"


class ClaimStatus(str, Enum):
    PENDING = "pending"
    VERIFICATION_REQUIRED = "verification_required"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"


class MatchStatus(str, Enum):
    SUGGESTED = "suggested"
    VIEWED = "viewed"
    DISMISSED = "dismissed"
    CLAIMED = "claimed"


class Tables:
    COLLEGES = "colleges"
    USER_PROFILES = "user_profiles"
    LOST_ITEMS = "lost_items"
    FOUND_ITEMS = "found_items"
    ITEM_PRIVATE_DETAILS = "item_private_details"
    ITEM_FEATURES = "item_features"
    ITEM_EMBEDDINGS = "item_embeddings"
    MATCHES = "matches"
    CLAIMS = "claims"
    VERIFICATION_QUESTIONS = "verification_questions"
    VERIFICATION_ATTEMPTS = "verification_attempts"
    MESSAGES = "messages"
    NOTIFICATIONS = "notifications"
    AUDIT_LOGS = "audit_logs"
