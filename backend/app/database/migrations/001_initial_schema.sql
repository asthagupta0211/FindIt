-- ============================================================================
-- FindIt: AI-Powered Campus Lost & Found Platform
-- Migration: 001_initial_schema.sql
-- Target: Supabase PostgreSQL with pgvector
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- ============================================================================
-- Enums
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE public.user_role AS ENUM ('student', 'college_admin', 'super_admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.item_status AS ENUM ('open', 'matched', 'claim_pending', 'verified', 'returned', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.item_kind AS ENUM ('lost', 'found');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.match_status AS ENUM ('suggested', 'viewed', 'dismissed', 'claimed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.claim_status AS ENUM ('pending', 'verification_required', 'under_review', 'approved', 'rejected', 'withdrawn');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.notification_type AS ENUM (
        'potential_match',
        'claim_request',
        'verification_result',
        'new_message',
        'item_returned',
        'admin_notice'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- Updated-at trigger helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. Colleges (Multi-tenant root)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.colleges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    domain TEXT UNIQUE,
    city TEXT,
    state TEXT,
    country TEXT NOT NULL DEFAULT 'India',
    logo_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_colleges_slug ON public.colleges(slug);
CREATE INDEX IF NOT EXISTS idx_colleges_domain ON public.colleges(domain);

DROP TRIGGER IF EXISTS trg_colleges_updated_at ON public.colleges;
CREATE TRIGGER trg_colleges_updated_at
    BEFORE UPDATE ON public.colleges
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. User Profiles (extends Supabase auth.users)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    college_id UUID REFERENCES public.colleges(id) ON DELETE RESTRICT,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    student_id TEXT,
    department TEXT,
    phone_encrypted TEXT,
    role public.user_role NOT NULL DEFAULT 'student',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    avatar_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_college ON public.user_profiles(college_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_role ON public.user_profiles(role);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
    BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper functions for RLS (SECURITY DEFINER avoids recursive RLS lookup)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.user_profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.current_user_college_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT college_id FROM public.user_profiles WHERE id = auth.uid();
$$;

-- ============================================================================
-- 3. Lost Items
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.lost_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    owner_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'unknown',
    color TEXT,
    brand TEXT,
    distinctive_features TEXT,
    last_known_location TEXT NOT NULL,
    lost_date DATE,
    lost_time_approx TEXT,
    image_path TEXT,
    status public.item_status NOT NULL DEFAULT 'open',
    estimated_value_tier TEXT NOT NULL DEFAULT 'standard' CHECK (estimated_value_tier IN ('low', 'standard', 'high')),
    ai_analyzed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lost_items_college_status ON public.lost_items(college_id, status);
CREATE INDEX IF NOT EXISTS idx_lost_items_owner ON public.lost_items(owner_id);
CREATE INDEX IF NOT EXISTS idx_lost_items_category ON public.lost_items(college_id, category);

DROP TRIGGER IF EXISTS trg_lost_items_updated_at ON public.lost_items;
CREATE TRIGGER trg_lost_items_updated_at
    BEFORE UPDATE ON public.lost_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. Found Items
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.found_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    finder_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'unknown',
    color TEXT,
    brand TEXT,
    material TEXT,
    shape TEXT,
    found_location TEXT NOT NULL,
    found_date DATE NOT NULL,
    found_time_approx TEXT,
    contact_preference TEXT NOT NULL DEFAULT 'in_app_only' CHECK (contact_preference IN ('in_app_only', 'campus_desk')),
    image_path TEXT,
    status public.item_status NOT NULL DEFAULT 'open',
    estimated_value_tier TEXT NOT NULL DEFAULT 'standard' CHECK (estimated_value_tier IN ('low', 'standard', 'high')),
    ai_analyzed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_found_items_college_status ON public.found_items(college_id, status);
CREATE INDEX IF NOT EXISTS idx_found_items_finder ON public.found_items(finder_id);
CREATE INDEX IF NOT EXISTS idx_found_items_category ON public.found_items(college_id, category);

DROP TRIGGER IF EXISTS trg_found_items_updated_at ON public.found_items;
CREATE TRIGGER trg_found_items_updated_at
    BEFORE UPDATE ON public.found_items
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. Private Verification Details (restricted, separate from public listings)
--    Never expose this table directly to students who are not the finder/admin.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.item_private_details (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    found_item_id UUID NOT NULL UNIQUE REFERENCES public.found_items(id) ON DELETE CASCADE,
    private_notes TEXT,
    is_high_value BOOLEAN NOT NULL DEFAULT FALSE,
    requires_manual_review BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_item_private_details_updated_at ON public.item_private_details;
CREATE TRIGGER trg_item_private_details_updated_at
    BEFORE UPDATE ON public.item_private_details
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 6. AI-Extracted Item Features (Structured JSON from Gemma 4)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.item_features (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    item_kind public.item_kind NOT NULL,
    lost_item_id UUID REFERENCES public.lost_items(id) ON DELETE CASCADE,
    found_item_id UUID REFERENCES public.found_items(id) ON DELETE CASCADE,
    model_name TEXT,
    category TEXT NOT NULL DEFAULT 'unknown',
    colors TEXT[] NOT NULL DEFAULT '{}',
    brand TEXT,
    shape TEXT,
    material TEXT,
    visible_text TEXT,
    distinguishing_marks TEXT[] NOT NULL DEFAULT '{}',
    raw_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    confidence NUMERIC(4, 3),
    verified_by_user BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_item_features_single_ref CHECK (
        (item_kind = 'lost' AND lost_item_id IS NOT NULL AND found_item_id IS NULL)
        OR (item_kind = 'found' AND found_item_id IS NOT NULL AND lost_item_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_item_features_lost ON public.item_features(lost_item_id);
CREATE INDEX IF NOT EXISTS idx_item_features_found ON public.item_features(found_item_id);
CREATE INDEX IF NOT EXISTS idx_item_features_college ON public.item_features(college_id);

DROP TRIGGER IF EXISTS trg_item_features_updated_at ON public.item_features;
CREATE TRIGGER trg_item_features_updated_at
    BEFORE UPDATE ON public.item_features
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 7. Item Embeddings (pgvector for SigLIP visual similarity)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.item_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    item_kind public.item_kind NOT NULL,
    lost_item_id UUID REFERENCES public.lost_items(id) ON DELETE CASCADE,
    found_item_id UUID REFERENCES public.found_items(id) ON DELETE CASCADE,
    embedding_model TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_item_embeddings_single_ref CHECK (
        (item_kind = 'lost' AND lost_item_id IS NOT NULL AND found_item_id IS NULL)
        OR (item_kind = 'found' AND found_item_id IS NOT NULL AND lost_item_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_item_embeddings_college ON public.item_embeddings(college_id);
CREATE INDEX IF NOT EXISTS idx_item_embeddings_ivfflat
    ON public.item_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- ============================================================================
-- 8. Matches (Candidate lost <-> found pairs within same college)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.matches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    lost_item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
    found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
    attribute_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
    visual_score NUMERIC(5, 4),
    location_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
    temporal_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
    overall_score NUMERIC(5, 4) NOT NULL DEFAULT 0,
    explanation JSONB NOT NULL DEFAULT '[]'::jsonb,
    status public.match_status NOT NULL DEFAULT 'suggested',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (lost_item_id, found_item_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_college_score ON public.matches(college_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_matches_lost ON public.matches(lost_item_id);
CREATE INDEX IF NOT EXISTS idx_matches_found ON public.matches(found_item_id);

DROP TRIGGER IF EXISTS trg_matches_updated_at ON public.matches;
CREATE TRIGGER trg_matches_updated_at
    BEFORE UPDATE ON public.matches
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 9. Claims
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
    lost_item_id UUID REFERENCES public.lost_items(id) ON DELETE SET NULL,
    claimant_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    match_id UUID REFERENCES public.matches(id) ON DELETE SET NULL,
    status public.claim_status NOT NULL DEFAULT 'pending',
    statement TEXT,
    requires_admin_review BOOLEAN NOT NULL DEFAULT FALSE,
    reviewed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    review_notes TEXT,
    attempt_count INT NOT NULL DEFAULT 0,
    cooldown_until TIMESTAMPTZ,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (found_item_id, claimant_id)
);

-- Prevent duplicate approved claims for the same found item
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_one_approved_per_item
    ON public.claims(found_item_id) WHERE status = 'approved';

CREATE INDEX IF NOT EXISTS idx_claims_college_status ON public.claims(college_id, status);
CREATE INDEX IF NOT EXISTS idx_claims_claimant ON public.claims(claimant_id);

DROP TRIGGER IF EXISTS trg_claims_updated_at ON public.claims;
CREATE TRIGGER trg_claims_updated_at
    BEFORE UPDATE ON public.claims
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 10. Verification Questions (answers stored strictly as salted hashes)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.verification_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    answer_hash TEXT NOT NULL,
    answer_salt TEXT NOT NULL,
    question_order INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verif_questions_item ON public.verification_questions(found_item_id);

-- ============================================================================
-- 11. Verification Attempts
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.verification_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    claimant_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    passed BOOLEAN NOT NULL DEFAULT FALSE,
    matched_count INT NOT NULL DEFAULT 0,
    total_questions INT NOT NULL DEFAULT 0,
    ip_hash TEXT,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_verif_attempts_claim ON public.verification_attempts(claim_id, attempted_at DESC);

-- ============================================================================
-- 12. Messages (unlocked ONLY after claim verification/approval)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
    claim_id UUID NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_claim_time ON public.messages(claim_id, created_at ASC);

-- ============================================================================
-- 13. Notifications
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID REFERENCES public.colleges(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
    type public.notification_type NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

-- ============================================================================
-- 14. Audit Logs
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    college_id UUID REFERENCES public.colleges(id) ON DELETE SET NULL,
    actor_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_college_time ON public.audit_logs(college_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id);

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================
ALTER TABLE public.colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.found_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_private_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Colleges: active colleges readable for registration; super_admin manages all
CREATE POLICY colleges_select_active ON public.colleges
    FOR SELECT USING (is_active = TRUE OR public.current_user_role() = 'super_admin');

CREATE POLICY colleges_super_admin_all ON public.colleges
    FOR ALL USING (public.current_user_role() = 'super_admin')
    WITH CHECK (public.current_user_role() = 'super_admin');

-- User profiles: self read/update limited; college_admin reads own college; super_admin reads all
CREATE POLICY profiles_select ON public.user_profiles
    FOR SELECT USING (
        id = auth.uid()
        OR public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

CREATE POLICY profiles_update_self ON public.user_profiles
    FOR UPDATE USING (id = auth.uid())
    WITH CHECK (id = auth.uid() AND role = public.current_user_role());

-- Lost items: college-scoped visibility
CREATE POLICY lost_items_select ON public.lost_items
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR college_id = public.current_user_college_id()
    );

CREATE POLICY lost_items_insert ON public.lost_items
    FOR INSERT WITH CHECK (
        owner_id = auth.uid()
        AND college_id = public.current_user_college_id()
    );

CREATE POLICY lost_items_update ON public.lost_items
    FOR UPDATE USING (
        owner_id = auth.uid()
        OR public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

-- Found items: college-scoped visibility
CREATE POLICY found_items_select ON public.found_items
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR college_id = public.current_user_college_id()
    );

CREATE POLICY found_items_insert ON public.found_items
    FOR INSERT WITH CHECK (
        finder_id = auth.uid()
        AND college_id = public.current_user_college_id()
    );

CREATE POLICY found_items_update ON public.found_items
    FOR UPDATE USING (
        finder_id = auth.uid()
        OR public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

-- Private details: ONLY finder or college_admin/super_admin (never other students)
CREATE POLICY private_details_select ON public.item_private_details
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
        OR EXISTS (
            SELECT 1 FROM public.found_items fi
            WHERE fi.id = found_item_id AND fi.finder_id = auth.uid()
        )
    );

CREATE POLICY private_details_insert ON public.item_private_details
    FOR INSERT WITH CHECK (
        college_id = public.current_user_college_id()
        AND EXISTS (
            SELECT 1 FROM public.found_items fi
            WHERE fi.id = found_item_id AND fi.finder_id = auth.uid()
        )
    );

-- Item features & embeddings: readable inside same college
CREATE POLICY item_features_select ON public.item_features
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR college_id = public.current_user_college_id()
    );

CREATE POLICY item_embeddings_select ON public.item_embeddings
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR college_id = public.current_user_college_id()
    );

-- Matches: owner of lost item, finder of found item, or admin
CREATE POLICY matches_select ON public.matches
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
        OR EXISTS (SELECT 1 FROM public.lost_items li WHERE li.id = lost_item_id AND li.owner_id = auth.uid())
        OR EXISTS (SELECT 1 FROM public.found_items fi WHERE fi.id = found_item_id AND fi.finder_id = auth.uid())
    );

-- Claims: claimant, finder of the item, or admin
CREATE POLICY claims_select ON public.claims
    FOR SELECT USING (
        claimant_id = auth.uid()
        OR public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
        OR EXISTS (SELECT 1 FROM public.found_items fi WHERE fi.id = found_item_id AND fi.finder_id = auth.uid())
    );

CREATE POLICY claims_insert ON public.claims
    FOR INSERT WITH CHECK (
        claimant_id = auth.uid()
        AND college_id = public.current_user_college_id()
    );

-- Verification questions: NO direct student SELECT on hashed answers; backend reads via service role.
CREATE POLICY verif_questions_admin_select ON public.verification_questions
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

-- Verification attempts: claimant reads own attempts; admins read college attempts
CREATE POLICY verif_attempts_select ON public.verification_attempts
    FOR SELECT USING (
        claimant_id = auth.uid()
        OR public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

-- Messages: ONLY approved claim's claimant or item finder (or admins)
CREATE POLICY messages_select ON public.messages
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
        OR EXISTS (
            SELECT 1 FROM public.claims c
            JOIN public.found_items fi ON fi.id = c.found_item_id
            WHERE c.id = claim_id
              AND c.status = 'approved'
              AND (c.claimant_id = auth.uid() OR fi.finder_id = auth.uid())
        )
    );

CREATE POLICY messages_insert ON public.messages
    FOR INSERT WITH CHECK (
        sender_id = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.claims c
            JOIN public.found_items fi ON fi.id = c.found_item_id
            WHERE c.id = claim_id
              AND c.status = 'approved'
              AND (c.claimant_id = auth.uid() OR fi.finder_id = auth.uid())
        )
    );

-- Notifications: recipient only (or super_admin)
CREATE POLICY notifications_select ON public.notifications
    FOR SELECT USING (user_id = auth.uid() OR public.current_user_role() = 'super_admin');

CREATE POLICY notifications_update_self ON public.notifications
    FOR UPDATE USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- Audit logs: admins only
CREATE POLICY audit_logs_select ON public.audit_logs
    FOR SELECT USING (
        public.current_user_role() = 'super_admin'
        OR (public.current_user_role() = 'college_admin' AND college_id = public.current_user_college_id())
    );

-- ============================================================================
-- Private Storage Bucket (item-images)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('item-images', 'item-images', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Authenticated users may upload images scoped under their college_id folder:
-- Path convention: <college_id>/<user_id>/<uuid>.<ext>
CREATE POLICY item_images_upload ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'item-images'
        AND (storage.foldername(name))[1] = public.current_user_college_id()::text
        AND (storage.foldername(name))[2] = auth.uid()::text
    );

CREATE POLICY item_images_select_college ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'item-images'
        AND (
            public.current_user_role() = 'super_admin'
            OR (storage.foldername(name))[1] = public.current_user_college_id()::text
        )
    );

-- Seed one initial demo college for local hackathon development
INSERT INTO public.colleges (name, slug, domain, city, state, country)
VALUES ('Demo Institute of Technology', 'demo-it', 'demo.edu', 'Bengaluru', 'Karnataka', 'India')
ON CONFLICT (slug) DO NOTHING;
