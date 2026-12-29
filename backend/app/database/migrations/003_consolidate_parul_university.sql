-- ============================================================================
-- FindIt: Consolidate Colleges to Parul University & Update College Admin Email
-- Migration: 003_consolidate_parul_university.sql
-- ============================================================================

DO $$
DECLARE
    target_college UUID := 'c07ee293-b6e4-4111-ad08-fd8a0e4e7ebd';
BEGIN
    -- Ensure the single university record exists with the preserved UUID
    -- (preserves Supabase Storage paths <college_id>/<user_id>/...)
    UPDATE public.colleges
       SET name = 'Parul University',
           slug = 'parul-university',
           city = 'Vadodara',
           country = 'IN',
           is_active = TRUE
     WHERE id = target_college;

    -- Move any users/items/records from any other college into Parul University
    UPDATE public.users SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.found_items SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.lost_items SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.item_features SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.item_embeddings SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.matches SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.claims SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.private_verification_secrets SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.verification_questions SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.verification_attempts SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.messages SET college_id = target_college WHERE college_id IS DISTINCT FROM target_college;
    UPDATE public.notifications SET college_id = target_college WHERE college_id IS NOT NULL AND college_id <> target_college;
    UPDATE public.audit_logs SET college_id = target_college WHERE college_id IS NOT NULL AND college_id <> target_college;

    -- Remove all other colleges so only Parul University remains
    DELETE FROM public.colleges WHERE id <> target_college;

    -- Update College Admin email in public.users (auth.users updated via Supabase Auth Admin API)
    UPDATE public.users
       SET email = 'admin.demo@paruluniversity.ac.in',
           role = 'college_admin',
           college_id = target_college
     WHERE id = 'aaebb8b9-09bd-4b21-a3bb-2c3e1cb151d4';
END $$;
