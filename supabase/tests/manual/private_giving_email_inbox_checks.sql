-- =============================================================================
-- Private giving email inbox checks (migration 20261228230000)
--
-- Runs in one transaction and rolls back. Run after both 20261227040000 and
-- 20261228230000 on a non-production database whose schema matches production.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _inbox_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _inbox_results TO authenticated, anon, service_role;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _inbox_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$$;

CREATE TEMP TABLE _inbox_users (name text PRIMARY KEY, id uuid) ON COMMIT DROP;
GRANT SELECT ON _inbox_users TO authenticated, anon, service_role;
INSERT INTO _inbox_users VALUES ('a', gen_random_uuid()), ('b', gen_random_uuid());
INSERT INTO auth.users (id, instance_id, aud, role, email, email_confirmed_at)
SELECT id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       name || '-' || id || '@example.com', now()
FROM _inbox_users;

CREATE FUNCTION pg_temp.wrapped() RETURNS jsonb LANGUAGE sql AS $$
  SELECT '{"v":1,"alg":"AES-256-GCM","kdf":"PBKDF2-SHA256","iterations":600000,"salt":"s","iv":"i","key_format":"pkcs8","ct":"c"}'::jsonb;
$$;

-- Donor A creates vault and alias (daily_limit = 2 to verify atomic quota check)
SELECT pg_temp.act_as((SELECT id FROM _inbox_users WHERE name = 'a'));
INSERT INTO public.donor_vaults (user_id, public_key, wrapped_private_key, consent_version, consented_at)
VALUES ((SELECT id FROM _inbox_users WHERE name = 'a'), repeat('A', 87), pg_temp.wrapped(), '2027-01-v1', now());
INSERT INTO public.donor_receipt_aliases (user_id, alias, daily_limit)
VALUES ((SELECT id FROM _inbox_users WHERE name = 'a'), 'abcd1234efgh5678', 2);

-- Donor A cannot insert directly into receipt_inbox or call create_receipt_inbox_item
DO $$
BEGIN
  INSERT INTO public.receipt_inbox (user_id, storage_path, size_bytes)
  VALUES ((SELECT id FROM _inbox_users WHERE name = 'a'), 'a/test.bin', 100);
  PERFORM pg_temp.check_that('donor cannot insert into receipt_inbox', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('donor cannot insert into receipt_inbox', true);
END;
$$;

DO $$
BEGIN
  PERFORM public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555555',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555555.bin',
    2048,
    104857600
  );
  PERFORM pg_temp.check_that('donor cannot call create_receipt_inbox_item', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('donor cannot call create_receipt_inbox_item', true);
END;
$$;
RESET ROLE;

-- Server resolves active alias and atomically enforces quota and key_version via RPC
SET LOCAL ROLE service_role;
DO $$
BEGIN
  INSERT INTO public.receipt_inbox (user_id, storage_path, size_bytes)
  VALUES ((SELECT id FROM _inbox_users WHERE name = 'a'), 'a/bypass.bin', 100);
  PERFORM pg_temp.check_that('direct receipt_inbox insert blocked without RPC', false);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that('direct receipt_inbox insert blocked without RPC', true);
END;
$$;

SELECT pg_temp.check_that('service_role resolves enabled alias',
  (SELECT count(*) FROM public.resolve_receipt_alias('abcd1234efgh5678')) = 1);
SELECT pg_temp.check_that('unknown alias returns empty',
  (SELECT count(*) FROM public.resolve_receipt_alias('zzzz9999yyyy8888')) = 0);

SELECT pg_temp.check_that('create_receipt_inbox_item inserts valid item',
  public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555555',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555555.bin',
    2048,
    5000
  ) = 'inserted');

SELECT pg_temp.check_that('create_receipt_inbox_item rejects stale key_version',
  public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555556',
    2,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555556.bin',
    1024,
    5000
  ) = 'unavailable');

SELECT pg_temp.check_that('create_receipt_inbox_item enforces account byte cap atomically',
  public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555557',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555557.bin',
    4000,
    5000
  ) = 'quota');

SELECT pg_temp.check_that('create_receipt_inbox_item enforces daily_limit atomically',
  public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555558',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555558.bin',
    1024,
    5000
  ) = 'inserted'
  AND public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555559',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555559.bin',
    512,
    5000
  ) = 'quota');
RESET ROLE;

-- Donor B cannot read or delete A's alias or inbox
SELECT pg_temp.act_as((SELECT id FROM _inbox_users WHERE name = 'b'));
SELECT pg_temp.check_that('other donor sees no alias',
  (SELECT count(*) FROM public.donor_receipt_aliases) = 0);
SELECT pg_temp.check_that('other donor sees no inbox item',
  (SELECT count(*) FROM public.receipt_inbox) = 0);
DELETE FROM public.receipt_inbox;
DELETE FROM public.donor_receipt_aliases;
RESET ROLE;

SELECT pg_temp.check_that('A''s inbox survived B''s delete',
  (SELECT count(*) FROM public.receipt_inbox WHERE id = '11111111-2222-4333-8444-555555555555') = 1);

-- Disabled alias is indistinguishable from unknown alias
UPDATE public.donor_receipt_aliases SET enabled = false WHERE user_id = (SELECT id FROM _inbox_users WHERE name = 'a');
SET LOCAL ROLE service_role;
SELECT pg_temp.check_that('disabled alias returns empty and blocks commit',
  (SELECT count(*) FROM public.resolve_receipt_alias('abcd1234efgh5678')) = 0
  AND public.create_receipt_inbox_item(
    'abcd1234efgh5678',
    '11111111-2222-4333-8444-555555555560',
    1,
    (SELECT id FROM _inbox_users WHERE name = 'a')::text || '/11111111-2222-4333-8444-555555555560.bin',
    512,
    50000
  ) = 'unavailable');
SELECT pg_temp.check_that('export_private_giving includes alias and inbox metadata only',
  (public.export_private_giving((SELECT id FROM _inbox_users WHERE name = 'a')) #> '{private_giving_records,receipt_alias,alias}') = '"abcd1234efgh5678"'::jsonb
  AND (public.export_private_giving((SELECT id FROM _inbox_users WHERE name = 'a')) #> '{private_giving_records,receipt_inbox,0,size_bytes}') IS NOT NULL);
RESET ROLE;

-- Delete all private records removes alias and inbox rows too
SELECT pg_temp.act_as((SELECT id FROM _inbox_users WHERE name = 'b'));
INSERT INTO public.donor_vaults (user_id, public_key, wrapped_private_key, consent_version, consented_at)
VALUES ((SELECT id FROM _inbox_users WHERE name = 'b'), repeat('B', 87), pg_temp.wrapped(), '2027-01-v1', now());
INSERT INTO public.donor_receipt_aliases (user_id, alias)
VALUES ((SELECT id FROM _inbox_users WHERE name = 'b'), 'bcde2345fghi6789');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.create_receipt_inbox_item(
  'bcde2345fghi6789',
  '22222222-3333-4444-8555-666666666666',
  1,
  (SELECT id FROM _inbox_users WHERE name = 'b')::text || '/22222222-3333-4444-8555-666666666666.bin',
  1024,
  104857600
);
RESET ROLE;
SELECT pg_temp.act_as((SELECT id FROM _inbox_users WHERE name = 'b'));
SELECT public.delete_private_giving_data();
RESET ROLE;
SELECT pg_temp.check_that('delete_private_giving_data removes alias and inbox rows',
  NOT EXISTS (SELECT 1 FROM public.donor_receipt_aliases WHERE user_id = (SELECT id FROM _inbox_users WHERE name = 'b'))
  AND NOT EXISTS (SELECT 1 FROM public.receipt_inbox WHERE user_id = (SELECT id FROM _inbox_users WHERE name = 'b')));

-- Account deletion cascades alias and inbox rows
DELETE FROM auth.users WHERE id = (SELECT id FROM _inbox_users WHERE name = 'a');
SELECT pg_temp.check_that('account deletion cascades alias and inbox',
  NOT EXISTS (SELECT 1 FROM public.donor_receipt_aliases WHERE user_id = (SELECT id FROM _inbox_users WHERE name = 'a'))
  AND NOT EXISTS (SELECT 1 FROM public.receipt_inbox WHERE user_id = (SELECT id FROM _inbox_users WHERE name = 'a')));

SELECT * FROM _inbox_results ORDER BY result DESC, test;

ROLLBACK;
