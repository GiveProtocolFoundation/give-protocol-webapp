-- =============================================================================
-- GP-79 follow-up: close sign-up route A for good
--
-- GP-79 (20261130000000) hardened handle_new_user_profile() so sign-up
-- metadata can request only donor or charity. Production also carried an
-- older trigger, on_auth_user_created -> public.handle_new_user(), created by
-- give-protocol-backend's migrations and never recorded in this repository.
-- It accepted type = 'admin' from raw_user_meta_data and, firing first in
-- trigger-name order, created the profile before the hardened trigger ran,
-- whose insert then hit ON CONFLICT DO NOTHING. With user_status defaulting
-- to 'active', any sign-up carrying {type: 'admin'} became an active admin.
--
-- Also dropped: two more backend-era functions that accept 'admin' and have
-- no caller (no trigger, no RPC use in src/ or supabase/functions/):
--   create_profile_for_user(uuid, text)  ensure_user_profile()
--
-- on_auth_user_created_profile -> handle_new_user_profile() remains the only
-- sign-up path that creates a profile.
-- =============================================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();
DROP FUNCTION IF EXISTS public.create_profile_for_user(uuid, text);
DROP FUNCTION IF EXISTS public.ensure_user_profile();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND t.tgname = 'on_auth_user_created_profile'
  ) THEN
    RAISE EXCEPTION 'on_auth_user_created_profile is missing; sign-ups would create no profile';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'auth' AND c.relname = 'users' AND NOT t.tgisinternal
      AND p.prosrc ~ '''admin'''
  ) THEN
    RAISE EXCEPTION 'a trigger on auth.users still references the admin type';
  END IF;
END $$;
