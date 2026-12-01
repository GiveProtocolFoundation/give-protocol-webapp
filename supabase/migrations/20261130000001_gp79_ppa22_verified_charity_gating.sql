-- =============================================================================
-- GP-79 follow-up (PR-1b): PPA v3.1 section 2.2, services "upon Verification"
--
-- A charity account may sign up, edit its profile and complete the
-- verification workflow. Acting for the organisation, or handling other
-- people's data on its behalf, requires a Verified status:
--   posting and editing volunteer opportunities and programs (causes),
--   reading and updating volunteer applications, confirming volunteer hours,
--   validating self-reported hours, issuing volunteer verifications,
--   recording impact metrics, and requesting withdrawals.
--
-- Implemented as RESTRICTIVE policies. A restrictive policy is ANDed with
-- every permissive policy on the table whatever its name, so this holds on
-- databases replayed from migrations and on staging, whose permissive
-- policies were partly applied by hand. Restrictive policies grant nothing.
-- Volunteers' own paths and admins are carved out explicitly. Tables or
-- columns that do not exist in a given database are skipped with a NOTICE.
--
-- Verified = the most recent charity_verifications row for the profile has
-- status 'verified' or 'approved', the profile is type charity and active.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_verified_charity_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_profile_id
      AND p.type = 'charity'
      AND p.user_status = 'active'
      AND (
        SELECT cv.status
        FROM public.charity_verifications cv
        WHERE cv.charity_id = p.id
        ORDER BY cv.created_at DESC NULLS LAST
        LIMIT 1
      ) IN ('verified', 'approved')
  );
$$;

-- volunteer_applications.charity_id is text on some databases.
CREATE OR REPLACE FUNCTION public.is_verified_charity_profile_text(p_profile_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id::text = p_profile_id
      AND public.is_verified_charity_profile(p.id)
  );
$$;

COMMENT ON FUNCTION public.is_verified_charity_profile(uuid) IS
  'TRUE when the profile is an active charity whose latest charity_verifications '
  'row is verified or approved. Gate for PPA 2.2 services.';

REVOKE ALL ON FUNCTION public.is_verified_charity_profile(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_verified_charity_profile_text(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_verified_charity_profile(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_verified_charity_profile_text(text) TO authenticated, service_role;

DO $$
DECLARE
  admin_expr  constant text := '(SELECT public.is_admin_user())';
  -- volunteer identity paths, built only from what exists
  vp_exists   boolean := to_regclass('public.volunteer_profiles') IS NOT NULL;

  -- Create one restrictive policy if the table and all columns exist.
  -- cmd: INSERT | UPDATE | SELECT; using_expr / check_expr may be NULL.
  spec record;
BEGIN
  CREATE TEMP TABLE _ppa22_specs (
    tbl text, cmd text, cols text[], using_expr text, check_expr text
  ) ON COMMIT DROP;

  INSERT INTO _ppa22_specs VALUES
    -- volunteer opportunities: post and edit
    ('volunteer_opportunities', 'INSERT', ARRAY['charity_id'], NULL,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),
    ('volunteer_opportunities', 'UPDATE', ARRAY['charity_id'],
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),

    -- programs
    ('causes', 'INSERT', ARRAY['charity_id'], NULL,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),
    ('causes', 'UPDATE', ARRAY['charity_id'],
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),

    -- volunteer applications: applicant PII
    ('volunteer_applications', 'SELECT', ARRAY['charity_id', 'applicant_id', 'opportunity_id'],
       '(SELECT auth.uid()) = applicant_id'
       || CASE WHEN vp_exists THEN
            ' OR applicant_id IN (SELECT vp.id FROM public.volunteer_profiles vp WHERE vp.user_id = (SELECT auth.uid()))'
          ELSE '' END
       || ' OR public.is_verified_charity_profile_text(charity_id::text)'
       || ' OR opportunity_id IN (SELECT vo.id FROM public.volunteer_opportunities vo'
       || ' WHERE public.is_verified_charity_profile(vo.charity_id))'
       || ' OR ' || admin_expr,
       NULL),
    ('volunteer_applications', 'UPDATE', ARRAY['charity_id', 'applicant_id'],
       '(SELECT auth.uid()) = applicant_id'
       || CASE WHEN vp_exists THEN
            ' OR applicant_id IN (SELECT vp.id FROM public.volunteer_profiles vp WHERE vp.user_id = (SELECT auth.uid()))'
          ELSE '' END
       || ' OR public.is_verified_charity_profile_text(charity_id::text) OR ' || admin_expr,
       NULL),

    -- volunteer hours: read and confirm
    ('volunteer_hours', 'SELECT', ARRAY['charity_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id'
       || CASE WHEN vp_exists THEN
            ' OR volunteer_id IN (SELECT vp.id FROM public.volunteer_profiles vp WHERE vp.user_id = (SELECT auth.uid()))'
          ELSE '' END
       || ' OR public.is_verified_charity_profile(charity_id) OR ' || admin_expr,
       NULL),
    ('volunteer_hours', 'UPDATE', ARRAY['charity_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id'
       || CASE WHEN vp_exists THEN
            ' OR volunteer_id IN (SELECT vp.id FROM public.volunteer_profiles vp WHERE vp.user_id = (SELECT auth.uid()))'
          ELSE '' END
       || ' OR public.is_verified_charity_profile(charity_id) OR ' || admin_expr,
       NULL),

    -- self-reported hours and validation requests: organisation side
    ('self_reported_hours', 'SELECT', ARRAY['organization_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id OR public.is_verified_charity_profile(organization_id) OR ' || admin_expr,
       NULL),
    ('self_reported_hours', 'UPDATE', ARRAY['organization_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id OR public.is_verified_charity_profile(organization_id) OR ' || admin_expr,
       NULL),
    ('validation_requests', 'SELECT', ARRAY['organization_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id OR public.is_verified_charity_profile(organization_id) OR ' || admin_expr,
       NULL),
    ('validation_requests', 'UPDATE', ARRAY['organization_id', 'volunteer_id'],
       '(SELECT auth.uid()) = volunteer_id OR public.is_verified_charity_profile(organization_id) OR ' || admin_expr,
       NULL),

    -- volunteer verifications (on-chain acceptance records)
    ('volunteer_verifications', 'INSERT', ARRAY['charity_id'], NULL,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),
    ('volunteer_verifications', 'UPDATE', ARRAY['charity_id'],
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),

    -- impact metrics and withdrawals
    ('impact_metrics', 'INSERT', ARRAY['charity_id'], NULL,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr),
    ('withdrawal_requests', 'INSERT', ARRAY['charity_id'], NULL,
       'public.is_verified_charity_profile(charity_id) OR ' || admin_expr);

  FOR spec IN SELECT * FROM _ppa22_specs LOOP
    IF to_regclass('public.' || spec.tbl) IS NULL THEN
      RAISE NOTICE 'PPA 2.2: table public.% not present, skipped', spec.tbl;
      CONTINUE;
    END IF;

    IF EXISTS (
      SELECT 1 FROM unnest(spec.cols) c
      WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns ic
        WHERE ic.table_schema = 'public' AND ic.table_name = spec.tbl AND ic.column_name = c
      )
    ) THEN
      RAISE NOTICE 'PPA 2.2: public.% lacks one of %, skipped', spec.tbl, spec.cols;
      CONTINUE;
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   'ppa22_verified_charity_' || lower(spec.cmd), spec.tbl);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR %s TO authenticated%s%s',
                   'ppa22_verified_charity_' || lower(spec.cmd), spec.tbl, spec.cmd,
                   CASE WHEN spec.using_expr IS NOT NULL THEN ' USING (' || spec.using_expr || ')' ELSE '' END,
                   CASE WHEN spec.check_expr IS NOT NULL THEN ' WITH CHECK (' || spec.check_expr || ')' ELSE '' END);
    RAISE NOTICE 'PPA 2.2: restrictive % policy on public.%', spec.cmd, spec.tbl;
  END LOOP;
END;
$$;
