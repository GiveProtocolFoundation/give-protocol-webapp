-- =============================================================================
-- Private giving records checks (migration 20261227040000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on a
-- non-production project whose tables match production. Every row of the final
-- SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _pg_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _pg_results TO authenticated, anon;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _pg_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

-- Act as a signed-in user, or as the database owner again
CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$$;

CREATE TEMP TABLE _pg_users (name text PRIMARY KEY, id uuid) ON COMMIT DROP;
GRANT SELECT ON _pg_users TO authenticated, anon;
INSERT INTO _pg_users VALUES ('a', gen_random_uuid()), ('b', gen_random_uuid());
INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at)
SELECT id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       name || '-' || id || '@example.com', now()
FROM _pg_users;

-- A payload long enough for the column check; the content is irrelevant here
CREATE FUNCTION pg_temp.payload() RETURNS text LANGUAGE sql AS $$
  SELECT repeat('Ab_-', 40);
$$;
CREATE FUNCTION pg_temp.wrapped() RETURNS jsonb LANGUAGE sql AS $$
  SELECT '{"v":1,"alg":"AES-256-GCM","kdf":"PBKDF2-SHA256","iterations":600000,"salt":"s","iv":"i","key_format":"pkcs8","ct":"c"}'::jsonb;
$$;

-- ---------------------------------------------------------------------------
-- Donor A creates a vault and a record
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as((SELECT id FROM _pg_users WHERE name = 'a'));

INSERT INTO public.donor_vaults (user_id, public_key, wrapped_private_key, consent_version, consented_at)
VALUES ((SELECT id FROM _pg_users WHERE name = 'a'), repeat('A', 87), pg_temp.wrapped(), '2027-01-v1', now());

INSERT INTO public.external_giving_records (id, user_id, schema_version, key_version, encrypted_payload)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', (SELECT id FROM _pg_users WHERE name = 'a'), 1, 1, pg_temp.payload());

SELECT pg_temp.check_that('owner reads own record',
  (SELECT count(*) FROM public.external_giving_records) = 1);

DO $$
BEGIN
  INSERT INTO public.external_giving_records (user_id, schema_version, key_version, encrypted_payload)
  VALUES ((SELECT id FROM _pg_users WHERE name = 'a'), 1, 7, pg_temp.payload());
  PERFORM pg_temp.check_that('record with a stale key version is refused', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('record with a stale key version is refused', true);
END;
$$;

RESET ROLE;

-- ---------------------------------------------------------------------------
-- Donor B cannot see, add to, change or delete A's data
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as((SELECT id FROM _pg_users WHERE name = 'b'));

SELECT pg_temp.check_that('other donor sees no vault',
  (SELECT count(*) FROM public.donor_vaults) = 0);
SELECT pg_temp.check_that('other donor sees no record',
  (SELECT count(*) FROM public.external_giving_records) = 0);

DO $$
BEGIN
  INSERT INTO public.external_giving_records (user_id, schema_version, key_version, encrypted_payload)
  VALUES ((SELECT id FROM _pg_users WHERE name = 'a'), 1, 1, pg_temp.payload());
  PERFORM pg_temp.check_that('other donor cannot add to A', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('other donor cannot add to A', true);
END;
$$;

UPDATE public.external_giving_records SET encrypted_payload = pg_temp.payload() || 'x';
DELETE FROM public.external_giving_records;
UPDATE public.donor_vaults SET public_key = repeat('B', 87);
DELETE FROM public.donor_vaults;
SELECT public.delete_private_giving_data();

RESET ROLE;

SELECT pg_temp.check_that('A''s record survived B''s attempts',
  (SELECT encrypted_payload FROM public.external_giving_records
   WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') = pg_temp.payload());
SELECT pg_temp.check_that('A''s vault survived B''s attempts',
  (SELECT public_key FROM public.donor_vaults
   WHERE user_id = (SELECT id FROM _pg_users WHERE name = 'a')) = repeat('A', 87));

-- ---------------------------------------------------------------------------
-- Anonymous callers get nothing; the IRS lookup works for them
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM count(*) FROM public.external_giving_records;
  PERFORM pg_temp.check_that('anon cannot read records', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('anon cannot read records', true);
END;
$$;
SELECT pg_temp.check_that('anon can call the US charity registry lookup',
  (public.lookup_charity_registry('US', '000000000', NULL) ->> 'registry_name') = 'IRS');
SELECT pg_temp.check_that('anon lookup reports unavailable countries honestly',
  (public.lookup_charity_registry('ZZ', NULL, 'Example Charity') ->> 'registry_available') = 'false');
DO $$
BEGIN
  PERFORM public.lookup_charity_registry('US', NULL, 'ab');
  PERFORM pg_temp.check_that('registry lookup refuses a too-short name', false);
EXCEPTION WHEN invalid_parameter_value THEN
  PERFORM pg_temp.check_that('registry lookup refuses a too-short name', true);
END;
$$;
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Export lists metadata only
-- ---------------------------------------------------------------------------
SELECT pg_temp.check_that('export lists the record without its contents',
  (public.export_private_giving((SELECT id FROM _pg_users WHERE name = 'a'))
     #> '{private_giving_records,records,0}') ? 'encrypted_size_bytes'
  AND public.export_private_giving((SELECT id FROM _pg_users WHERE name = 'a'))::text
      NOT LIKE '%' || pg_temp.payload() || '%');
SELECT pg_temp.check_that('export of an account without the feature adds nothing',
  public.export_private_giving((SELECT id FROM _pg_users WHERE name = 'b')) = '{}'::jsonb);
SELECT pg_temp.check_that('export_account includes the private giving section',
  public.export_account((SELECT id FROM _pg_users WHERE name = 'a')) ? 'private_giving_records');

-- ---------------------------------------------------------------------------
-- Reset after a lost code: new key version, old records gone
-- ---------------------------------------------------------------------------
SELECT pg_temp.act_as((SELECT id FROM _pg_users WHERE name = 'a'));
SELECT pg_temp.check_that('reset returns the next key version',
  public.reset_private_giving_vault(repeat('C', 87), pg_temp.wrapped(), 1) = 2);
SELECT pg_temp.check_that('reset deleted the unreadable records',
  (SELECT count(*) FROM public.external_giving_records) = 0);
DO $$
BEGIN
  PERFORM public.reset_private_giving_vault(repeat('D', 87), pg_temp.wrapped(), 1);
  PERFORM pg_temp.check_that('reset with an outdated version is refused', false);
EXCEPTION WHEN serialization_failure THEN
  PERFORM pg_temp.check_that('reset with an outdated version is refused', true);
END;
$$;
INSERT INTO public.external_giving_records (id, user_id, schema_version, key_version, encrypted_payload)
VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', (SELECT id FROM _pg_users WHERE name = 'a'), 1, 2, pg_temp.payload());
-- Restoring the same id twice adds nothing
INSERT INTO public.external_giving_records (id, user_id, schema_version, key_version, encrypted_payload)
VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', (SELECT id FROM _pg_users WHERE name = 'a'), 1, 2, pg_temp.payload())
ON CONFLICT (id) DO NOTHING;
SELECT pg_temp.check_that('restoring the same id twice adds nothing',
  (SELECT count(*) FROM public.external_giving_records) = 1);
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Reminder candidates: never backed up, first records older than 3 days
-- ---------------------------------------------------------------------------
UPDATE public.external_giving_records SET created_at = now() - INTERVAL '5 days';
SELECT pg_temp.check_that('donor without a backup is a reminder candidate',
  EXISTS (SELECT 1 FROM public.private_giving_reminder_candidates(500) c
          WHERE c.user_id = (SELECT id FROM _pg_users WHERE name = 'a') AND c.kind = 'first'));
UPDATE public.donor_vaults SET last_backup_at = now();
SELECT pg_temp.check_that('donor with a recent backup is not a candidate in a non-January month',
  extract(month FROM now()) = 1 OR NOT EXISTS (
    SELECT 1 FROM public.private_giving_reminder_candidates(500) c
    WHERE c.user_id = (SELECT id FROM _pg_users WHERE name = 'a')));

-- ---------------------------------------------------------------------------
-- Deleting the account deletes the vault and records
-- ---------------------------------------------------------------------------
DELETE FROM auth.users WHERE id = (SELECT id FROM _pg_users WHERE name = 'a');
SELECT pg_temp.check_that('account deletion cascades',
  NOT EXISTS (SELECT 1 FROM public.donor_vaults WHERE user_id = (SELECT id FROM _pg_users WHERE name = 'a'))
  AND NOT EXISTS (SELECT 1 FROM public.external_giving_records WHERE user_id = (SELECT id FROM _pg_users WHERE name = 'a')));

SELECT * FROM _pg_results ORDER BY result DESC, test;

ROLLBACK;
