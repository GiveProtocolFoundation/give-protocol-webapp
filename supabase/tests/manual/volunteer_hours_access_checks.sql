-- =============================================================================
-- Volunteer hours access checks (migration 20261227010000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :verified_charity_user_id    auth.users.id of a verified charity
--   :unverified_charity_user_id  auth.users.id of a charity that is not verified
--   :volunteer_user_id           auth.users.id of a donor/volunteer account
--                                without a volunteer_profiles row
-- Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _vh_results (test text, result text) ON COMMIT DROP;
CREATE TEMP TABLE _vh_ids ON COMMIT DROP AS
SELECT
  (SELECT id FROM public.profiles WHERE user_id = ':verified_charity_user_id')   AS verified_profile,
  (SELECT id FROM public.profiles WHERE user_id = ':unverified_charity_user_id') AS unverified_profile,
  (SELECT id FROM public.profiles WHERE user_id = ':volunteer_user_id')          AS volunteer_profile,
  gen_random_uuid() AS applicant,
  gen_random_uuid() AS verified_opportunity,
  gen_random_uuid() AS unverified_opportunity;
GRANT ALL ON _vh_results, _vh_ids TO authenticated;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _vh_results VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' END);
$$;

-- Returns the error code of a statement, or 'ok'. Its changes are undone.
CREATE FUNCTION pg_temp.outcome(p_sql text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION USING ERRCODE = 'ZZ001';
EXCEPTION
  WHEN SQLSTATE 'ZZ001' THEN RETURN 'ok';
  WHEN others THEN RETURN SQLSTATE;
END;
$$;

-- One applicant with an application to each charity, and one pending and one
-- approved entry of 2 and 3 hours for each charity.
INSERT INTO public.volunteer_profiles (id, user_id, full_name)
SELECT applicant, ':volunteer_user_id', 'Hours check' FROM _vh_ids;
INSERT INTO public.volunteer_opportunities (id, charity_id, title, description, skills, commitment, location, type, status)
SELECT verified_opportunity, verified_profile, 'Hours check', 'rolled back', '{}'::text[], 'one-time', 'Remote', 'remote', 'active' FROM _vh_ids
UNION ALL
SELECT unverified_opportunity, unverified_profile, 'Hours check', 'rolled back', '{}'::text[], 'one-time', 'Remote', 'remote', 'active' FROM _vh_ids;
INSERT INTO public.volunteer_applications (opportunity_id, charity_id, applicant_id, full_name, email, availability, commitment_type)
SELECT verified_opportunity, verified_profile::text, applicant, 'Hours check', 'hours-check@example.invalid', '{}'::jsonb, 'one-time' FROM _vh_ids
UNION ALL
SELECT unverified_opportunity, unverified_profile::text, applicant, 'Hours check', 'hours-check@example.invalid', '{}'::jsonb, 'one-time' FROM _vh_ids;
INSERT INTO public.volunteer_hours (volunteer_id, charity_id, hours, date_performed, status)
SELECT i.volunteer_profile, c.id, h.hours, CURRENT_DATE, h.status
FROM _vh_ids i
CROSS JOIN LATERAL (VALUES (i.verified_profile), (i.unverified_profile)) c(id)
CROSS JOIN (VALUES (2, 'pending'), (3, 'approved')) h(hours, status);

SET LOCAL ROLE authenticated;

-- Verified charity ------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':verified_charity_user_id', 'role', 'authenticated')::text, true);

SELECT pg_temp.check_that('C1 verified charity reads its approved hours',
  (SELECT sum(hours) >= 3 FROM public.volunteer_hours WHERE charity_id = verified_profile AND status = 'approved'))
FROM _vh_ids;
SELECT pg_temp.check_that('C2 verified charity sees no hours of another charity',
  NOT EXISTS (SELECT 1 FROM public.volunteer_hours WHERE charity_id = unverified_profile)) FROM _vh_ids;
SELECT pg_temp.check_that('C3 verified charity sees its applicant''s profile',
  EXISTS (SELECT 1 FROM public.volunteer_profiles WHERE id = applicant)) FROM _vh_ids;
SELECT pg_temp.check_that('C4 verified charity reads its applications',
  EXISTS (SELECT 1 FROM public.volunteer_applications WHERE opportunity_id = verified_opportunity)) FROM _vh_ids;
WITH changed AS (
  UPDATE public.volunteer_hours SET status = 'approved'
  WHERE charity_id = (SELECT verified_profile FROM _vh_ids) AND status = 'pending'
  RETURNING 1
)
SELECT pg_temp.check_that('C5 verified charity approves pending hours', count(*) >= 1) FROM changed;

-- Unverified charity ----------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':unverified_charity_user_id', 'role', 'authenticated')::text, true);

SELECT pg_temp.check_that('U1 unverified charity reads no hours',
  NOT EXISTS (SELECT 1 FROM public.volunteer_hours));
SELECT pg_temp.check_that('U2 unverified charity sees no applicant profile',
  NOT EXISTS (SELECT 1 FROM public.volunteer_profiles));

-- Volunteer -------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':volunteer_user_id', 'role', 'authenticated')::text, true);

SELECT pg_temp.check_that('V1 volunteer sees only their own profile',
  (SELECT count(*) = 1 FROM public.volunteer_profiles));

-- volunteer_hours: 42501 is a refusal by the rules. A pending entry may still
-- meet the foreign key on volunteer_id (23503), which is checked afterwards.
SELECT pg_temp.check_that('V2 pending hours pass the rules',
  pg_temp.outcome(format('INSERT INTO public.volunteer_hours (volunteer_id, charity_id, hours, date_performed) VALUES (%L, %L, 2, CURRENT_DATE)',
    ':volunteer_user_id', verified_profile)) IN ('ok', '23503')) FROM _vh_ids;
SELECT pg_temp.check_that('V3 approved hours are refused',
  pg_temp.outcome(format('INSERT INTO public.volunteer_hours (volunteer_id, charity_id, hours, date_performed, status) VALUES (%L, %L, 2, CURRENT_DATE, ''approved'')',
    ':volunteer_user_id', verified_profile)) = '42501') FROM _vh_ids;
SELECT pg_temp.check_that('V4 pending hours with an approval date are refused',
  pg_temp.outcome(format('INSERT INTO public.volunteer_hours (volunteer_id, charity_id, hours, date_performed, approved_at) VALUES (%L, %L, 2, CURRENT_DATE, now())',
    ':volunteer_user_id', verified_profile)) = '42501') FROM _vh_ids;

SELECT pg_temp.check_that('S1 self-reported hours can start as ' || s.status,
  pg_temp.outcome(format('INSERT INTO public.self_reported_hours (volunteer_id, activity_date, hours, activity_type, description, organization_id, validation_status) VALUES (%L, CURRENT_DATE, 2, %L, %L, %L, %L)',
    ':volunteer_user_id', (enum_range(NULL::public.activity_type_enum))[1], repeat('check ', 10), verified_profile, s.status)) = 'ok')
FROM _vh_ids, (VALUES ('unvalidated'), ('pending'), ('expired')) s(status);
SELECT pg_temp.check_that('S2 self-reported hours cannot start as validated',
  pg_temp.outcome(format('INSERT INTO public.self_reported_hours (volunteer_id, activity_date, hours, activity_type, description, organization_id, validation_status) VALUES (%L, CURRENT_DATE, 2, %L, %L, %L, ''validated'')',
    ':volunteer_user_id', (enum_range(NULL::public.activity_type_enum))[1], repeat('check ', 10), verified_profile)) = '42501') FROM _vh_ids;
SELECT pg_temp.check_that('S3 self-reported hours cannot start with approved hours',
  pg_temp.outcome(format('INSERT INTO public.self_reported_hours (volunteer_id, activity_date, hours, activity_type, description, organization_id, validation_status, approved_hours) VALUES (%L, CURRENT_DATE, 2, %L, %L, %L, ''pending'', 24)',
    ':volunteer_user_id', (enum_range(NULL::public.activity_type_enum))[1], repeat('check ', 10), verified_profile)) = '42501') FROM _vh_ids;

RESET ROLE;

SELECT test, result FROM _vh_results ORDER BY test;

ROLLBACK;
