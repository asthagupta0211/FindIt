-- ============================================================================
-- FindIt: Performance Composite Indexes for Hot Queries
-- Migration: 004_performance_indexes.sql
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_claims_claimant_created
    ON public.claims(claimant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_claims_found_item_status
    ON public.claims(found_item_id, status);

CREATE INDEX IF NOT EXISTS idx_found_items_finder_created
    ON public.found_items(finder_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lost_items_reporter_created
    ON public.lost_items(reporter_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
    ON public.notifications(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_private_secrets_item_required
    ON public.private_verification_secrets(found_item_id, is_required, created_at);
