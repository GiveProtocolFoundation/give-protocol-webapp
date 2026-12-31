-- =============================================================================
-- Wallet link, passkey and payout wallet checks (migration 20261230040000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :user_id        auth.users.id of a person with a user_identities row
--   :other_user_id  auth.users.id of another one
--   :charity_ein    an EIN no charity_profiles row uses
-- Run as the database owner. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _so_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _so_results TO anon, authenticated;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _so_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

CREATE FUNCTION pg_temp.check_refused(p_test text, p_sql text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  PERFORM pg_temp.check_that(p_test, false, 'no error');
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM pg_temp.check_that(p_test, true);
END;
$$;

UPDATE public.user_identities SET wallet_address = '0xwallet-link-check-a' WHERE user_id = ':user_id';
UPDATE public.user_identities SET wallet_address = '0xwallet-link-check-b' WHERE user_id = ':other_user_id';

INSERT INTO public.user_passkeys (user_id, credential_id, public_key)
VALUES (':user_id', 'so-check-a', 'key-a'), (':other_user_id', 'so-check-b', 'key-b');
INSERT INTO public.charity_profiles (id, ein, name, claimed_by, wallet_address)
VALUES ('00000000-0000-4000-8000-000000000799', ':charity_ein', 'Payout check', ':user_id', '0xcurrent');

SET LOCAL ROLE anon;
SELECT pg_temp.check_refused('A visitor cannot add a passkey',
  $$INSERT INTO public.user_passkeys (user_id, credential_id, public_key) VALUES (':user_id', 'so-check-c', 'key-c')$$);
SELECT pg_temp.check_refused('A visitor cannot change a passkey',
  $$UPDATE public.user_passkeys SET public_key = 'key-c'$$);
SELECT pg_temp.check_refused('A visitor cannot read sign-in challenges',
  $$SELECT * FROM public.passkey_challenges$$);
SELECT pg_temp.check_refused('A visitor cannot add a wallet link',
  $$INSERT INTO public.user_identities (user_id, wallet_address) VALUES (':user_id', '0xwallet-link-check-c')$$);
SELECT pg_temp.check_refused('A visitor cannot read wallet links',
  $$SELECT * FROM public.user_identities$$);
RESET ROLE;

SELECT set_config('request.jwt.claims', json_build_object('sub', ':user_id', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_that('A person reads only their own row',
  (SELECT array_agg(ui.user_id::text) = ARRAY[':user_id'] FROM public.user_identities ui));
SELECT pg_temp.check_refused('A person cannot put a wallet on their own row',
  $$UPDATE public.user_identities SET wallet_address = '0xwallet-link-check-c' WHERE user_id = ':user_id'$$);
SELECT pg_temp.check_refused('A person cannot add a wallet link',
  $$INSERT INTO public.user_identities (user_id, wallet_address) VALUES (gen_random_uuid(), '0xwallet-link-check-c')$$);
SELECT pg_temp.check_refused('A person cannot change how they sign in',
  $$UPDATE public.user_identities SET primary_auth_method = 'wallet', wallet_address = NULL WHERE user_id = ':user_id'$$);
UPDATE public.user_identities SET wallet_address = NULL, wallet_linked_at = NULL;
SELECT pg_temp.check_that('A person lists only their own passkeys',
  (SELECT array_agg(up.user_id::text) = ARRAY[':user_id'] FROM public.user_passkeys up WHERE up.credential_id LIKE 'so-check-%'));
SELECT pg_temp.check_refused('A person cannot add a passkey',
  $$INSERT INTO public.user_passkeys (user_id, credential_id, public_key) VALUES (':other_user_id', 'so-check-c', 'key-c')$$);
SELECT pg_temp.check_refused('A person cannot change a passkey',
  $$UPDATE public.user_passkeys SET public_key = 'key-c'$$);
SELECT pg_temp.check_refused('A person cannot write sign-in challenges',
  $$INSERT INTO public.passkey_challenges (challenge, type) VALUES ('c', 'authentication')$$);
DELETE FROM public.user_passkeys up WHERE up.credential_id LIKE 'so-check-%';
INSERT INTO public.charity_wallets (charity_profile_id, wallet_address, chain_id, wallet_type,
  custodian_name, custodian_attestation_doc_url, onboarding_status, is_primary)
VALUES ('00000000-0000-4000-8000-000000000799', '0xbrowser', 8453, 'institutional', 'C', 'https://example.invalid', 'official', true);
RESET ROLE;

SELECT pg_temp.check_that('A person can unlink their own wallet',
  (SELECT ui.wallet_address IS NULL FROM public.user_identities ui WHERE ui.user_id = ':user_id'));
SELECT pg_temp.check_that('Unlinking leaves other people''s wallets alone',
  (SELECT ui.wallet_address = '0xwallet-link-check-b' FROM public.user_identities ui WHERE ui.user_id = ':other_user_id'));

SELECT pg_temp.check_that('A person deletes only their own passkeys',
  (SELECT array_agg(up.credential_id) = ARRAY['so-check-b'] FROM public.user_passkeys up WHERE up.credential_id LIKE 'so-check-%'));
SELECT pg_temp.check_that('Marking a wallet official in the browser does not move the payout address',
  (SELECT cp.wallet_address = '0xcurrent' FROM public.charity_profiles cp WHERE cp.id = '00000000-0000-4000-8000-000000000799'));

SELECT set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
UPDATE public.charity_wallets cw SET wallet_address = '0xserver'
WHERE cw.charity_profile_id = '00000000-0000-4000-8000-000000000799';
SELECT pg_temp.check_that('The server still moves it',
  (SELECT cp.wallet_address = '0xserver' FROM public.charity_profiles cp WHERE cp.id = '00000000-0000-4000-8000-000000000799'));

SELECT * FROM _so_results;

ROLLBACK;
