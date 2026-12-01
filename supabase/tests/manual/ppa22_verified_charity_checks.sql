-- =============================================================================
-- PPA 2.2 verified-charity gating checks (migration 20261130000001)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :unverified_charity_user_id  auth.users.id of a charity whose latest
--                                charity_verifications row is not verified
--   :verified_charity_user_id    auth.users.id of a verified charity
--   :volunteer_user_id           auth.users.id of a donor/volunteer account
-- Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _ppa22_results (test text, result text) ON COMMIT DROP;
CREATE TEMP TABLE _ppa22_ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.profiles WHERE user_id = ':unverified_charity_user_id') AS unverified_profile,
  (SELECT id FROM public.profiles WHERE user_id = ':verified_charity_user_id')   AS verified_profile;
GRANT ALL ON _ppa22_results, _ppa22_ids TO authenticated;

-- Seed one application per charity as the database owner.
INSERT INTO public.volunteer_applications (charity_id, applicant_id, full_name, email, availability, commitment_type, status)
SELECT unverified_profile::text, ':volunteer_user_id', 'PPA22 Check', 'ppa22-check@example.invalid', '{}'::jsonb, 'one-time', 'pending'
FROM _ppa22_ids;
INSERT INTO public.volunteer_applications (charity_id, applicant_id, full_name, email, availability, commitment_type, status)
SELECT verified_profile::text, ':volunteer_user_id', 'PPA22 Check', 'ppa22-check@example.invalid', '{}'::jsonb, 'one-time', 'pending'
FROM _ppa22_ids;

SET LOCAL ROLE authenticated;

-- Unverified charity ---------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':unverified_charity_user_id', 'role', 'authenticated')::text, true);

DO $t$
DECLARE pid uuid := (SELECT unverified_profile FROM _ppa22_ids); n integer;
BEGIN
  BEGIN
    INSERT INTO public.volunteer_opportunities (charity_id, title, description, skills, commitment, location, type, status)
    VALUES (pid, 'PPA22 check', 'rolled back', '{}', 'one-time', 'Remote', 'remote', 'active');
    INSERT INTO _ppa22_results VALUES ('P1 unverified charity posts an opportunity', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _ppa22_results VALUES ('P1 unverified charity posts an opportunity', 'PASS: ' || sqlerrm);
  END;

  BEGIN
    INSERT INTO public.causes (charity_id, name, description, target_amount, category)
    VALUES (pid, 'PPA22 check', 'rolled back', 100, 'other');
    INSERT INTO _ppa22_results VALUES ('P2 unverified charity creates a program', 'FAIL: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _ppa22_results VALUES ('P2 unverified charity creates a program', 'PASS: ' || sqlerrm);
  END;

  SELECT count(*) INTO n FROM public.volunteer_applications WHERE charity_id = pid::text;
  INSERT INTO _ppa22_results VALUES ('P3 unverified charity reads applicant data',
    CASE WHEN n = 0 THEN 'PASS: 0 rows visible' ELSE 'FAIL: ' || n || ' rows visible' END);
END;
$t$;

-- Verified charity -----------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':verified_charity_user_id', 'role', 'authenticated')::text, true);

DO $t$
DECLARE pid uuid := (SELECT verified_profile FROM _ppa22_ids); n integer;
BEGIN
  BEGIN
    INSERT INTO public.volunteer_opportunities (charity_id, title, description, skills, commitment, location, type, status)
    VALUES (pid, 'PPA22 check', 'rolled back', '{}', 'one-time', 'Remote', 'remote', 'active');
    INSERT INTO _ppa22_results VALUES ('P4 verified charity posts an opportunity', 'PASS: allowed');
  EXCEPTION WHEN others THEN
    INSERT INTO _ppa22_results VALUES ('P4 verified charity posts an opportunity', 'FAIL: ' || sqlerrm);
  END;

  SELECT count(*) INTO n FROM public.volunteer_applications WHERE charity_id = pid::text;
  INSERT INTO _ppa22_results VALUES ('P5 verified charity reads its applications',
    CASE WHEN n >= 1 THEN 'PASS: ' || n || ' visible' ELSE 'FAIL: 0 rows visible' END);
END;
$t$;

-- Volunteer ------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':volunteer_user_id', 'role', 'authenticated')::text, true);

DO $t$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM public.volunteer_applications WHERE email = 'ppa22-check@example.invalid';
  INSERT INTO _ppa22_results VALUES ('P6 volunteer reads own applications',
    CASE WHEN n = 2 THEN 'PASS: 2 visible' ELSE 'FAIL: ' || n || ' visible' END);
END;
$t$;

RESET ROLE;

SELECT test, result FROM _ppa22_results ORDER BY test;

ROLLBACK;
