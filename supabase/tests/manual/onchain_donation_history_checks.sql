-- =============================================================================
-- Crypto donation history checks (migration 20261230050000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on
-- a non-production project. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _oc_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _oc_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

-- One gift, as the function sends it: 1.99 and 0.01 of an 18-decimal token
CREATE FUNCTION pg_temp.gift(p_tx text, p_donor text, p_charity text, p_symbol text DEFAULT 'ETH')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'tx_hash', p_tx, 'log_index', 1, 'block_number', 100, 'donated_at', now() - interval '1 day',
    'donation_ref', '0xref', 'cause_id', NULL, 'donor_address', p_donor,
    'charity_address', p_charity, 'token_address', '0x0000000000000000000000000000000000000000',
    'charity_units', '1990000000000000000', 'fee_units', '10000000000000000',
    'token_symbol', p_symbol, 'token_decimals', CASE WHEN p_symbol IS NULL THEN NULL ELSE 18 END);
$$;

DO $t$
DECLARE
  c_main    text := '0x00000000000000000000000000000000000000a1';
  c_test    text := '0x00000000000000000000000000000000000000a2';
  w_charity text := '0x00000000000000000000000000000000000000c1';
  w_old     text := '0x00000000000000000000000000000000000000c0';
  w_donor   text := '0x00000000000000000000000000000000000000d1';
  u_charity uuid := gen_random_uuid();
  u_other   uuid := gen_random_uuid();
  u_donor   uuid := gen_random_uuid();
  p_charity uuid;
  p_donor   uuid;
  v_profile uuid;
  v_other   uuid;
  v_start   bigint;
  v_n       integer;
  d         public.donations%ROWTYPE;
  cd        public.charity_details%ROWTYPE;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (u_charity, 'oc-charity@example.test'), (u_other, 'oc-other@example.test'),
    (u_donor, 'oc-donor@example.test');
  DELETE FROM public.profiles WHERE user_id IN (u_charity, u_other, u_donor);
  INSERT INTO public.profiles (user_id, type) VALUES (u_charity, 'charity') RETURNING id INTO p_charity;
  INSERT INTO public.profiles (user_id, type) VALUES (u_other, 'charity');
  INSERT INTO public.profiles (user_id, type) VALUES (u_donor, 'donor') RETURNING id INTO p_donor;
  -- Stored with capitals, as wallets show them
  INSERT INTO public.charity_profiles (ein, name, claimed_by, wallet_address)
  VALUES ('OC-1', 'Crypto Check Charity', u_charity, upper(w_charity)) RETURNING id INTO v_profile;
  INSERT INTO public.charity_wallet_designations_history
    (charity_profile_id, action, previous_address, new_address)
  VALUES (v_profile, 'change_promoted', w_old, w_charity);
  INSERT INTO public.onchain_contracts (chain_id, address, version, is_test, next_block, added_at)
  VALUES (999001, c_main, 'v3', false, 50, now() - interval '1 day'),
         (999002, c_test, 'v3', true, 50, now());

  -- One run at a time
  v_start := public.start_onchain_index_run(999001, c_main);
  PERFORM pg_temp.check_that('a run starts where the last stopped', v_start = 50);
  PERFORM pg_temp.check_that('a second run is refused',
    public.start_onchain_index_run(999001, c_main) IS NULL);
  UPDATE public.onchain_contracts SET run_started_at = now() - interval '16 minutes' WHERE chain_id = 999001;
  PERFORM pg_temp.check_that('a run that died is replaced',
    public.start_onchain_index_run(999001, c_main) = 50);

  -- Recording
  v_n := public.finish_onchain_index_run(999001, c_main, 200, jsonb_build_array(
    pg_temp.gift('0xt1', w_donor, w_charity), pg_temp.gift('0xt2', w_donor, w_old),
    pg_temp.gift('0xt3', w_donor, '0x00000000000000000000000000000000000000ff'),
    pg_temp.gift('0xt4', w_donor, w_charity, NULL)), NULL);
  PERFORM pg_temp.check_that('gifts are recorded', v_n = 4, v_n::text);
  v_n := public.finish_onchain_index_run(999001, c_main, 200,
    jsonb_build_array(pg_temp.gift('0xt1', w_donor, w_charity)), NULL);
  PERFORM pg_temp.check_that('the same gift is not recorded twice', v_n = 0, v_n::text);
  PERFORM public.finish_onchain_index_run(999001, c_main, 250, '[]', 'network down');
  PERFORM pg_temp.check_that('progress and the error are kept', EXISTS (
    SELECT 1 FROM public.onchain_contracts WHERE chain_id = 999001 AND next_block = 250
      AND last_error = 'network down' AND run_started_at IS NULL AND last_success_at IS NOT NULL));
  PERFORM public.finish_onchain_index_run(999001, c_main, 180, '[]', 'network down');
  PERFORM pg_temp.check_that('a late run does not move the position back',
    (SELECT next_block FROM public.onchain_contracts WHERE chain_id = 999001) = 250);
  PERFORM public.finish_onchain_index_run(999002, c_test, 200,
    jsonb_build_array(pg_temp.gift('0xt5', w_donor, w_charity)), NULL);

  -- Publishing
  PERFORM pg_temp.check_that('nothing is shown before it has a price',
    public.publish_onchain_donations() = 0);
  UPDATE public.onchain_donations SET usd_price = 1500.5 WHERE chain_id IN (999001, 999002)
    AND token_symbol IS NOT NULL;
  v_n := public.publish_onchain_donations();
  PERFORM pg_temp.check_that('gifts to the current and earlier wallet are shown', v_n = 2, v_n::text);
  PERFORM pg_temp.check_that('publishing again adds nothing', public.publish_onchain_donations() = 0);
  PERFORM pg_temp.check_that('test network gifts are never shown',
    NOT EXISTS (SELECT 1 FROM public.donations WHERE tx_hash = '0xt5'));
  SELECT * INTO d FROM public.donations WHERE tx_hash = '0xt1';
  PERFORM pg_temp.check_that('amounts are dollars, tokens beside them',
    d.amount = 3001 AND d.amount_usd = 3001 AND d.token_amount = 2 AND d.token_symbol = 'ETH'
      AND d.chain_id = 999001 AND d.charity_id = p_charity, row_to_json(d)::text);
  PERFORM pg_temp.check_that('dated when given', d.created_at < now() - interval '23 hours');

  -- Balances
  SELECT * INTO cd FROM public.charity_details WHERE profile_id = p_charity;
  PERFORM pg_temp.check_that('crypto counts as received, never as payable',
    cd.total_received = 6002 AND cd.available_balance = 0, row_to_json(cd)::text);
  INSERT INTO public.donations (charity_id, amount) VALUES (p_charity, 10);
  SELECT * INTO cd FROM public.charity_details WHERE profile_id = p_charity;
  PERFORM pg_temp.check_that('other gifts still count for both',
    cd.total_received = 6012 AND cd.available_balance = 10, row_to_json(cd)::text);
  DELETE FROM public.donations WHERE charity_id = p_charity AND tx_hash IS NULL;
  SELECT * INTO cd FROM public.charity_details WHERE profile_id = p_charity;
  PERFORM pg_temp.check_that('removing one takes both back',
    cd.total_received = 6002 AND cd.available_balance = 0, row_to_json(cd)::text);

  -- Donors
  PERFORM pg_temp.check_that('an unknown donor has no name', d.donor_id IS NULL);
  INSERT INTO public.user_identities (user_id, wallet_address) VALUES (u_donor, upper(w_donor));
  PERFORM public.publish_onchain_donations();
  PERFORM pg_temp.check_that('linking the wallet later claims the gifts',
    (SELECT count(*) FROM public.donations WHERE donor_id = p_donor) = 2);

  -- Two charities, one wallet
  INSERT INTO public.charity_profiles (ein, name, claimed_by, wallet_address)
  VALUES ('OC-2', 'Second Charity', u_other, w_charity) RETURNING id INTO v_other;
  PERFORM pg_temp.check_that('a wallet two charities use belongs to neither',
    public.onchain_charity_profile(w_charity) IS NULL);
  DELETE FROM public.charity_profiles WHERE id = v_other;

  -- Alerts
  UPDATE public.onchain_donations SET recorded_at = now() - interval '7 hours' WHERE chain_id IN (999001, 999002);
  UPDATE public.onchain_contracts SET last_success_at = now() - interval '7 hours' WHERE chain_id = 999001;
  PERFORM pg_temp.check_that('a gift that cannot be shown raises an alert, with its reason',
    (SELECT array_agg(a.description LIKE '%0xt3: no single charity%' OR a.description LIKE '%0xt4: token not known')
     FROM public.onchain_donation_alerts() a
     WHERE a.alert_type = 'onchain_gift_not_shown' AND a.description LIKE '%99900%') = ARRAY[true, true]);
  PERFORM pg_temp.check_that('a network that stopped raises an alert',
    (SELECT count(*) FROM public.onchain_donation_alerts() a
     WHERE a.alert_type = 'onchain_index_stopped' AND a.description LIKE '%999001%network down%') = 1);

  -- Access
  PERFORM pg_temp.check_that('visitors and users cannot reach any of it', NOT EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) r
    WHERE has_table_privilege(r, 'public.onchain_contracts', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege(r, 'public.onchain_donations', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege(r, 'public.start_onchain_index_run(integer,text)', 'EXECUTE')
       OR has_function_privilege(r, 'public.finish_onchain_index_run(integer,text,bigint,jsonb,text)', 'EXECUTE')
       OR has_function_privilege(r, 'public.onchain_charity_profile(text)', 'EXECUTE')
       OR has_function_privilege(r, 'public.onchain_donor_profile(text)', 'EXECUTE')
       OR has_function_privilege(r, 'public.publish_onchain_donations()', 'EXECUTE')
       OR has_function_privilege(r, 'public.onchain_donation_alerts()', 'EXECUTE')
       OR has_function_privilege(r, 'public.invoke_index_onchain_donations()', 'EXECUTE')));
END;
$t$;

SELECT * FROM _oc_results;
ROLLBACK;
