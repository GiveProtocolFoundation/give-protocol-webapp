-- =============================================================================
-- GP-79 / GP-48: role and admin status come only from the server
--
-- Audit: give-protocol-contracts/AUDIT_FINDINGS.md (GP-48, GP-79)
-- Plan:  FIX_PLAN_GP-47_GP-48.md, section 4
--
-- Closes three routes by which any account holder could obtain the admin role:
--   A. sign-up metadata `type: 'admin'` copied into profiles.type by the
--      handle_new_user_profile() trigger;
--   B. admin checks that trusted auth.jwt() -> 'user_metadata' ->> 'type',
--      which every user can set with supabase.auth.updateUser();
--   C. own-row policies on profiles that allowed changing type, role and
--      user_status.
--
-- Drift note: the staging database already carries hand-applied versions of
-- some of these objects that are not in any migration. This file therefore
-- rewrites the admin predicate inside whatever definition is live, instead of
-- replaying repository text, and fails if any user_metadata.type check
-- remains afterwards.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. is_admin_user(): profiles only, active accounts only
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin_user()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.user_id = (SELECT auth.uid())
      AND p.type = 'admin'
      AND p.user_status = 'active'
  );
END;
$$;

COMMENT ON FUNCTION public.is_admin_user() IS
  'TRUE when the caller has an active profile with type = admin. Reads only '
  'public.profiles, whose type column clients cannot write (GP-79). Never '
  'consult user_metadata for authorization.';

REVOKE ALL ON FUNCTION public.is_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_user() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Functions: replace user_metadata admin checks with is_admin_user()
--    Function bodies are stored verbatim, so the source spellings used in this
--    repository are matched. Grants survive CREATE OR REPLACE.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r       record;
  def     text;
  newdef  text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname <> 'is_admin_user'
      AND p.prosrc ~* $re$'user_metadata'\s*(::\s*text\s*)?\)?\s*->>\s*'type'$re$
  LOOP
    def := pg_get_functiondef(r.oid);

    -- (auth.jwt() -> 'user_metadata' ->> 'type')  ->  bare form
    newdef := regexp_replace(
      def,
      $re$\(\s*auth\.jwt\(\)\s*->\s*'user_metadata'\s*->>\s*'type'\s*\)$re$,
      $rep$auth.jwt() -> 'user_metadata' ->> 'type'$rep$,
      'gi');

    -- ... IS DISTINCT FROM 'admin'  ->  NOT public.is_admin_user()
    newdef := regexp_replace(
      newdef,
      $re$auth\.jwt\(\)\s*->\s*'user_metadata'\s*->>\s*'type'\s*IS\s+DISTINCT\s+FROM\s*'admin'$re$,
      'NOT public.is_admin_user()',
      'gi');

    -- ... = 'admin'  ->  public.is_admin_user()
    newdef := regexp_replace(
      newdef,
      $re$auth\.jwt\(\)\s*->\s*'user_metadata'\s*->>\s*'type'\s*=\s*'admin'$re$,
      'public.is_admin_user()',
      'gi');

    IF newdef ~* $re$'user_metadata'\s*(::\s*text\s*)?\)?\s*->>\s*'type'$re$ THEN
      RAISE EXCEPTION
        'GP-79: % still reads user_metadata.type after rewrite; fix it by hand',
        r.oid::regprocedure;
    END IF;

    EXECUTE newdef;
    RAISE NOTICE 'GP-79: rewrote admin check in %', r.oid::regprocedure;
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Policies: same rewrite on the deparsed expressions, via ALTER POLICY so
--    command, roles and permissiveness are kept.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r          record;
  new_qual   text;
  new_check  text;
  admin_re   constant text :=
    $re$\(\s*\(\s*auth\.jwt\(\)\s*->\s*'user_metadata'::text\s*\)\s*->>\s*'type'::text\s*\)\s*=\s*'admin'::text$re$;
  admin_sel_re constant text :=
    $re$\(\s*SELECT\s+\(\s*\(\s*auth\.jwt\(\)\s*->\s*'user_metadata'::text\s*\)\s*->>\s*'type'::text\s*\)(\s+AS\s+\w+)?\s*\)\s*=\s*'admin'::text$re$;
  left_re    constant text := $re$'user_metadata'(::text)?\)?\s*->>\s*'type'$re$;
  sql        text;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE coalesce(qual, '') ~* left_re
       OR coalesce(with_check, '') ~* left_re
  LOOP
    new_qual  := regexp_replace(regexp_replace(r.qual, admin_sel_re, '(SELECT public.is_admin_user())', 'gi'),
                                admin_re, '(SELECT public.is_admin_user())', 'gi');
    new_check := regexp_replace(regexp_replace(r.with_check, admin_sel_re, '(SELECT public.is_admin_user())', 'gi'),
                                admin_re, '(SELECT public.is_admin_user())', 'gi');

    IF coalesce(new_qual, '') ~* left_re OR coalesce(new_check, '') ~* left_re THEN
      RAISE EXCEPTION
        'GP-79: policy % on %.% still reads user_metadata.type after rewrite; fix it by hand',
        r.policyname, r.schemaname, r.tablename;
    END IF;

    sql := format('ALTER POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
    IF new_qual IS NOT NULL THEN
      sql := sql || format(' USING (%s)', new_qual);
    END IF;
    IF new_check IS NOT NULL THEN
      sql := sql || format(' WITH CHECK (%s)', new_check);
    END IF;

    EXECUTE sql;
    RAISE NOTICE 'GP-79: rewrote admin check in policy % on %.%',
      r.policyname, r.schemaname, r.tablename;
  END LOOP;
END;
$$;

-- admin_read_all_profiles (present in migration-replayed databases) only
-- honoured app_metadata. Align it with is_admin_user(); the function is
-- SECURITY DEFINER, so calling it from a profiles policy does not recurse.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'admin_read_all_profiles'
  ) THEN
    ALTER POLICY "admin_read_all_profiles" ON public.profiles
      USING (
        (SELECT public.is_admin_user())
        OR (SELECT auth.jwt() -> 'app_metadata' ->> 'type') = 'admin'
        OR (SELECT auth.role()) = 'service_role'
      );
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. Own-row access to profiles
--    Rows are created by handle_new_user_profile(); the client fallbacks that
--    insert a row may only create donor or charity rows for themselves.
--    Updates are limited to the columns the UI writes (step 5).
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND type IN ('donor', 'charity')
    AND coalesce(role, 'donor') IN ('donor', 'charity', 'volunteer')
    AND coalesce(user_status, 'active') = 'active'
  );

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 5. Column privileges
--    Client writes found in src/: insert (user_id, type); update (meta, country).
-- -----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;
GRANT INSERT (user_id, type) ON public.profiles TO authenticated;
GRANT UPDATE (meta, country) ON public.profiles TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. Guard trigger: redundant with step 5 by design, so a later GRANT ALL
--    cannot silently reopen route C. SECURITY DEFINER functions run as their
--    owner and are unaffected.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_protect_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') AND (
       NEW.type        IS DISTINCT FROM OLD.type
    OR NEW.role        IS DISTINCT FROM OLD.role
    OR NEW.user_status IS DISTINCT FROM OLD.user_status
    OR NEW.user_id     IS DISTINCT FROM OLD.user_id
  ) THEN
    RAISE EXCEPTION
      'profiles.type, role, user_status and user_id can only be changed by the platform'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_protect_privileged_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_protect_privileged_columns ON public.profiles;
CREATE TRIGGER profiles_protect_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_protect_privileged_columns();

-- -----------------------------------------------------------------------------
-- 7. Sign-up trigger: the requested type may be donor or charity, never admin.
--    Body otherwise identical to 20261129000000_vetting_form_charity_request.sql.
--    Under PPA 2.2 a charity account gains platform services only once
--    Verified; see 20261130000001.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tax_id TEXT;
BEGIN
  INSERT INTO public.profiles (user_id, type)
  VALUES (
    NEW.id,
    CASE
      WHEN NEW.raw_user_meta_data->>'type' = 'charity' THEN 'charity'
      ELSE 'donor'
    END
  )
  ON CONFLICT DO NOTHING;

  -- Vetting-form charity signup: has a taxId (local/registration ID) but no
  -- IRS `ein`. The IRS-claim form stores `ein`, so the `ein IS NULL` guard
  -- keeps this from double-creating requests for registry charities.
  IF COALESCE(NEW.raw_user_meta_data->>'type', '') = 'charity'
     AND NEW.raw_user_meta_data->>'taxId' IS NOT NULL
     AND btrim(NEW.raw_user_meta_data->>'taxId') <> ''
     AND NEW.raw_user_meta_data->>'ein' IS NULL THEN

    v_tax_id := regexp_replace(
      btrim(NEW.raw_user_meta_data->>'taxId'),
      '-',
      '',
      'g'
    );

    INSERT INTO public.charity_requests (ein, user_id)
    VALUES (v_tax_id, NEW.id)
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user_profile() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.handle_new_user_profile IS
  'Signup hook: creates the profiles row (type donor or charity only; admin is '
  'never taken from sign-up metadata, GP-79) and, for vetting-form charity '
  'signups (type=charity + taxId, no ein), a pending charity_requests row. '
  'SECURITY DEFINER.';

-- -----------------------------------------------------------------------------
-- 8. Data: remove a stale admin claim from user_metadata where the profile is
--    not admin, so the UI stops showing admin chrome to those accounts. Real
--    admins keep their claim; it is no longer consulted for authorization.
-- -----------------------------------------------------------------------------
UPDATE auth.users u
SET raw_user_meta_data = u.raw_user_meta_data - 'type'
WHERE u.raw_user_meta_data->>'type' = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = u.id AND p.type = 'admin'
  );
