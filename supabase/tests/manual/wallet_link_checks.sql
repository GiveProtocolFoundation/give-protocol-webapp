-- =============================================================================
-- Wallet link checks (migration 20261230020000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :user_id        auth.users.id of a person with a user_identities row
--   :other_user_id  auth.users.id of another one
-- Run as the database owner. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _wl_results (test text, result text) ON COMMIT DROP;
GRANT ALL ON _wl_results TO anon, authenticated;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _wl_results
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

SET LOCAL ROLE anon;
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
RESET ROLE;

SELECT pg_temp.check_that('A person can unlink their own wallet',
  (SELECT ui.wallet_address IS NULL FROM public.user_identities ui WHERE ui.user_id = ':user_id'));
SELECT pg_temp.check_that('Unlinking leaves other people''s wallets alone',
  (SELECT ui.wallet_address = '0xwallet-link-check-b' FROM public.user_identities ui WHERE ui.user_id = ':other_user_id'));

SELECT * FROM _wl_results;

ROLLBACK;
