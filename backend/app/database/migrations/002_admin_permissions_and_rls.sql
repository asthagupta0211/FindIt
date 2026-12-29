-- ============================================================================
-- FindIt: Admin Permissions, Privilege-Escalation Fixes & RLS Hardening
-- Migration: 002_admin_permissions_and_rls.sql
-- Target: Live Supabase PostgreSQL database
-- ============================================================================
-- Notes:
--   1. Idempotent: safe to run multiple times.
--   2. Fixes CRITICAL privilege escalation in public.users UPDATE policy where
--      a college_admin could promote themselves (or others) to super_admin.
--   3. Adds BEFORE UPDATE trigger on public.users enforcing column-level
--      role/college/suspension/verification boundaries for non-service-role JWTs.
--   4. Adds missing admin RLS policies (claims UPDATE/DELETE, audit_logs INSERT,
--      notifications INSERT, matches/features/embeddings/verification_* admin access).
--   5. Adds WITH CHECK constraints on found_items and lost_items UPDATE policies
--      to prevent cross-college hijacking or owner spoofing.
--   6. Adds safe UUID regex guard on storage.objects foldername casts.
--   7. Adds claims.claimant_statement TEXT so claimant statements are never lost
--      or overwritten by admin_notes.
--   8. Adds public.users.department TEXT (accepted by /auth/register).
-- ============================================================================

-- 1. Missing columns aligned with backend API & schemas
ALTER TABLE public.claims
    ADD COLUMN IF NOT EXISTS claimant_statement TEXT;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS department TEXT;

-- 2. Helper function to check active admin role safely (excludes suspended users)
CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND is_suspended = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_any_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid()
          AND role IN ('college_admin', 'super_admin')
          AND is_suspended = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.users WHERE id = auth.uid() AND is_suspended = FALSE;
$$;

CREATE OR REPLACE FUNCTION public.current_user_college_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT college_id FROM public.users WHERE id = auth.uid() AND is_suspended = FALSE;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid()
          AND role = 'super_admin'
          AND is_suspended = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_college_admin_of(target_college UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT target_college IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid()
          AND role = 'college_admin'
          AND college_id = target_college
          AND is_suspended = FALSE
    );
$$;

CREATE OR REPLACE FUNCTION public.is_valid_uuid(val TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT val IS NOT NULL AND val ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

-- 3. Trigger enforcing column-level privilege boundaries on public.users
CREATE OR REPLACE FUNCTION public.enforce_user_privilege_boundaries()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    actor_uid UUID := auth.uid();
    actor_role public.user_role;
    actor_college UUID;
    actor_suspended BOOLEAN;
BEGIN
    -- Service role / direct database admin SQL has no auth.uid()
    IF actor_uid IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT role, college_id, is_suspended
      INTO actor_role, actor_college, actor_suspended
      FROM public.users
     WHERE id = actor_uid;

    IF actor_role IS NULL OR actor_suspended THEN
        RAISE EXCEPTION 'Forbidden: account is not active.'
            USING ERRCODE = '42501';
    END IF;

    -- Super admins may manage roles, colleges, verification, and suspension
    IF actor_role = 'super_admin' THEN
        RETURN NEW;
    END IF;

    -- Nobody except super_admin may change role or college_id
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'Forbidden: only platform super administrators may change user roles.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.college_id IS DISTINCT FROM OLD.college_id THEN
        RAISE EXCEPTION 'Forbidden: only platform super administrators may reassign colleges.'
            USING ERRCODE = '42501';
    END IF;

    -- College admin may only suspend/unsuspend or verify students in their own college
    IF actor_role = 'college_admin' THEN
        IF OLD.college_id IS DISTINCT FROM actor_college THEN
            RAISE EXCEPTION 'Forbidden: cannot modify users outside your college.'
                USING ERRCODE = '42501';
        END IF;
        IF OLD.role <> 'student' AND OLD.id <> actor_uid THEN
            RAISE EXCEPTION 'Forbidden: college administrators cannot modify other administrators.'
                USING ERRCODE = '42501';
        END IF;
        IF OLD.id = actor_uid AND NEW.is_suspended IS DISTINCT FROM OLD.is_suspended THEN
            RAISE EXCEPTION 'Forbidden: cannot suspend or unsuspend yourself.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- Regular student self-update: cannot alter suspension or email verification
    IF NEW.is_suspended IS DISTINCT FROM OLD.is_suspended THEN
        RAISE EXCEPTION 'Forbidden: cannot modify suspension status.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
        RAISE EXCEPTION 'Forbidden: cannot modify email verification status.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_privilege_boundaries ON public.users;
CREATE TRIGGER trg_users_privilege_boundaries
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.enforce_user_privilege_boundaries();

-- 4. Harden RLS on public.users (replace vulnerable combined policy)
DROP POLICY IF EXISTS users_update_self_or_admin ON public.users;
DROP POLICY IF EXISTS users_update_self ON public.users;
DROP POLICY IF EXISTS users_update_college_admin ON public.users;
DROP POLICY IF EXISTS users_update_super_admin ON public.users;
DROP POLICY IF EXISTS users_insert_super_admin ON public.users;
DROP POLICY IF EXISTS users_delete_super_admin ON public.users;

CREATE POLICY users_update_self ON public.users
    FOR UPDATE
    USING (id = auth.uid() AND public.is_active_user())
    WITH CHECK (
        id = auth.uid()
        AND role = public.current_user_role()
        AND college_id IS NOT DISTINCT FROM public.current_user_college_id()
    );

CREATE POLICY users_update_college_admin ON public.users
    FOR UPDATE
    USING (
        public.is_college_admin_of(college_id)
        AND role = 'student'
    )
    WITH CHECK (
        public.is_college_admin_of(college_id)
        AND role = 'student'
    );

CREATE POLICY users_update_super_admin ON public.users
    FOR UPDATE
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

CREATE POLICY users_insert_super_admin ON public.users
    FOR INSERT
    WITH CHECK (public.is_super_admin());

CREATE POLICY users_delete_super_admin ON public.users
    FOR DELETE
    USING (public.is_super_admin());

-- 5. Add explicit WITH CHECK on found_items and lost_items UPDATE policies
DROP POLICY IF EXISTS found_items_update_finder_or_admin ON public.found_items;
CREATE POLICY found_items_update_finder_or_admin ON public.found_items
    FOR UPDATE
    USING (
        (finder_id = auth.uid() AND public.is_active_user())
        OR public.is_college_admin_of(college_id)
        OR public.is_super_admin()
    )
    WITH CHECK (
        (finder_id = auth.uid() AND college_id = public.current_user_college_id() AND public.is_active_user())
        OR public.is_college_admin_of(college_id)
        OR public.is_super_admin()
    );

DROP POLICY IF EXISTS lost_items_update_owner_or_admin ON public.lost_items;
CREATE POLICY lost_items_update_owner_or_admin ON public.lost_items
    FOR UPDATE
    USING (
        (reporter_id = auth.uid() AND public.is_active_user())
        OR public.is_college_admin_of(college_id)
        OR public.is_super_admin()
    )
    WITH CHECK (
        (reporter_id = auth.uid() AND college_id = public.current_user_college_id() AND public.is_active_user())
        OR public.is_college_admin_of(college_id)
        OR public.is_super_admin()
    );

-- 6. Claims: add missing admin UPDATE and super_admin DELETE policies
DROP POLICY IF EXISTS claims_update_admin ON public.claims;
CREATE POLICY claims_update_admin ON public.claims
    FOR UPDATE
    USING (public.is_college_admin_of(college_id) OR public.is_super_admin())
    WITH CHECK (public.is_college_admin_of(college_id) OR public.is_super_admin());

DROP POLICY IF EXISTS claims_delete_super_admin ON public.claims;
CREATE POLICY claims_delete_super_admin ON public.claims
    FOR DELETE
    USING (public.is_super_admin());

-- 7. Audit logs: append-only INSERT policy for active admins (no UPDATE/DELETE)
DROP POLICY IF EXISTS audit_logs_insert_admin ON public.audit_logs;
CREATE POLICY audit_logs_insert_admin ON public.audit_logs
    FOR INSERT
    WITH CHECK (
        actor_id = auth.uid()
        AND (
            public.is_super_admin()
            OR public.is_college_admin_of(college_id)
        )
    );

-- 8. Notifications: allow active admins to insert notices within their scope
DROP POLICY IF EXISTS notifications_insert_admin ON public.notifications;
CREATE POLICY notifications_insert_admin ON public.notifications
    FOR INSERT
    WITH CHECK (
        public.is_super_admin()
        OR public.is_college_admin_of(college_id)
    );

-- 9. Matches: admin moderation UPDATE / DELETE policies
DROP POLICY IF EXISTS matches_manage_admin ON public.matches;
CREATE POLICY matches_manage_admin ON public.matches
    FOR ALL
    USING (public.is_college_admin_of(college_id) OR public.is_super_admin())
    WITH CHECK (public.is_college_admin_of(college_id) OR public.is_super_admin());

-- 10. Item features & embeddings: admin management policies
DROP POLICY IF EXISTS item_features_manage_admin ON public.item_features;
CREATE POLICY item_features_manage_admin ON public.item_features
    FOR ALL
    USING (public.is_college_admin_of(college_id) OR public.is_super_admin())
    WITH CHECK (public.is_college_admin_of(college_id) OR public.is_super_admin());

DROP POLICY IF EXISTS item_embeddings_manage_admin ON public.item_embeddings;
CREATE POLICY item_embeddings_manage_admin ON public.item_embeddings
    FOR ALL
    USING (public.is_college_admin_of(college_id) OR public.is_super_admin())
    WITH CHECK (public.is_college_admin_of(college_id) OR public.is_super_admin());

-- 11. Verification questions: admin read/manage policy (never answer secrets — those stay in private_verification_secrets)
DROP POLICY IF EXISTS verification_questions_manage_admin ON public.verification_questions;
CREATE POLICY verification_questions_manage_admin ON public.verification_questions
    FOR ALL
    USING (public.is_college_admin_of(college_id) OR public.is_super_admin())
    WITH CHECK (public.is_college_admin_of(college_id) OR public.is_super_admin());

-- 12. Harden storage.objects policies against non-UUID folder cast errors
DROP POLICY IF EXISTS item_images_delete_owner_or_admin ON storage.objects;
CREATE POLICY item_images_delete_owner_or_admin ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'item-images'
        AND (
            (storage.foldername(name))[2] = auth.uid()::text
            OR (
                public.is_valid_uuid((storage.foldername(name))[1])
                AND public.is_college_admin_of(((storage.foldername(name))[1])::uuid)
            )
            OR public.is_super_admin()
        )
    );

DROP POLICY IF EXISTS item_images_select_same_college_or_super ON storage.objects;
CREATE POLICY item_images_select_same_college_or_super ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'item-images'
        AND (
            (storage.foldername(name))[1] = public.current_user_college_id()::text
            OR public.is_super_admin()
        )
    );

DROP POLICY IF EXISTS item_images_upload_own_college_folder ON storage.objects;
CREATE POLICY item_images_upload_own_college_folder ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'item-images'
        AND public.is_active_user()
        AND (storage.foldername(name))[1] = public.current_user_college_id()::text
        AND (storage.foldername(name))[2] = auth.uid()::text
    );
