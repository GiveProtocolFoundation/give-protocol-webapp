-- =============================================================================
-- Reconciliation checks (migration 20261230060000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on
-- a non-production project without gifts in January 2026. A month that agrees,
-- then one planted error after another. Every row should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _rc_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _rc_results
  VALUES (p_test, CASE WHEN COALESCE(p_ok, false) THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

-- The differences of the test month, as 'code reference expected>found, ...'
CREATE FUNCTION pg_temp.found() RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(string_agg(d.code || ' ' || d.reference || ' ' || COALESCE(d.expected_cents::text, '-')
    || '>' || COALESCE(d.found_cents::text, '-'), ', ' ORDER BY d.code, d.reference), 'none')
  FROM public.reconciliation_differences('2026-01-01Z', '2026-02-01Z') d;
$$;

-- Plants an error, compares the differences, and takes the error out again
CREATE FUNCTION pg_temp.catches(p_test text, p_error text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_found text;
BEGIN
  BEGIN
    EXECUTE p_error;
    v_found := pg_temp.found();
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'undo' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.check_that(p_test, v_found = p_expected, v_found);
END;
$$;

DO $t$
DECLARE
  u_admin   uuid := gen_random_uuid();
  u_charity uuid := gen_random_uuid();
  p_charity uuid;
  v_fund    uuid;
  v_run     uuid;
  v_grant   uuid;
  v_deposit uuid;
  g1        uuid;
  g2        uuid;
  g3        uuid;
  v_page    jsonb;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (u_admin, 'rc-admin@example.test'), (u_charity, 'rc-charity@example.test');
  DELETE FROM public.profiles WHERE user_id IN (u_admin, u_charity);
  INSERT INTO public.profiles (user_id, type) VALUES (u_charity, 'charity') RETURNING id INTO p_charity;
  INSERT INTO public.profiles (user_id, type, role) VALUES (u_admin, 'admin', 'admin');

  -- Three gifts of 100, 50 and 30 dollars; the last is refunded
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, processor, transaction_id, created_at)
  VALUES (p_charity, 10000, 'USD', 'completed', 'helcim', 'rc1', '2026-01-05 12:00Z') RETURNING id INTO g1;
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, processor, transaction_id, created_at)
  VALUES (p_charity, 5000, 'USD', 'completed', 'helcim', 'rc2', '2026-01-06 12:00Z') RETURNING id INTO g2;
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, processor, transaction_id, created_at)
  VALUES (p_charity, 3000, 'USD', 'completed', 'helcim', 'rc3', '2026-01-06 13:00Z') RETURNING id INTO g3;
  INSERT INTO public.fiat_refunds (donation_id, amount_cents, currency, reason, status, processor, processor_refund_id, refunded_at)
  VALUES (g3, 3000, 'USD', 'test', 'completed', 'helcim', 'rc4', '2026-01-07 12:00Z');

  -- What Helcim lists, in Mountain Time
  UPDATE public.processor_syncs SET covered_from = '2025-12-01Z', covered_until = '2025-12-01Z'
  WHERE processor = 'helcim';
  PERFORM public.record_processor_transactions('helcim', '[
    {"transaction_id":"rc1","batch_id":"b1","kind":"payment","amount_cents":10000,"currency":"USD","local_time":"2026-01-05 05:00:00"},
    {"transaction_id":"rc2","batch_id":"b2","kind":"payment","amount_cents":5000,"currency":"USD","local_time":"2026-01-06 05:00:00"},
    {"transaction_id":"rc3","batch_id":"b2","kind":"payment","amount_cents":3000,"currency":"USD","local_time":"2026-01-06 06:00:00"},
    {"transaction_id":"rc4","batch_id":"b3","kind":"refund","amount_cents":3000,"currency":"USD","local_time":"2026-01-07 05:00:00"}
  ]', '2026-03-01Z');
  PERFORM pg_temp.check_that('Mountain Time is converted', EXISTS (
    SELECT 1 FROM public.processor_transactions WHERE transaction_id = 'rc1' AND occurred_at = '2026-01-05 12:00Z'));

  -- One grant for the first two gifts
  INSERT INTO public.charity_fiat_funds (charity_id, currency, status) VALUES (p_charity, 'USD', 'inactive') RETURNING id INTO v_fund;
  INSERT INTO public.fiat_forwarding_runs (period_label, period_start, period_end, status, ppa_rules_snapshot)
  VALUES ('rc-2026-01', '2026-01-01Z', '2026-01-31Z', 'completed', '{}') RETURNING id INTO v_run;
  INSERT INTO public.fiat_forwarding_grants (run_id, fund_id, charity_id, period_label, currency,
    cleared_contributions_cents, fees_cents, dispute_holds_cents, hold_credits_cents, net_grant_cents,
    donation_count, status, payment_method, payment_reference, sent_at, settled_at)
  VALUES (v_run, v_fund, p_charity, 'rc-2026-01', 'USD', 15000, 75, 0, 0, 14925, 2, 'settled', 'ach', 'ACH-1',
    '2026-01-30Z', '2026-01-31Z') RETURNING id INTO v_grant;
  INSERT INTO public.fiat_forwarding_grant_donations (grant_id, donation_id, amount_cents)
  VALUES (v_grant, g1, 10000), (v_grant, g2, 5000);
  INSERT INTO public.charity_fiat_ledger_entries (fund_id, charity_id, entry_type, amount_cents, currency, donation_id, occurred_at)
  VALUES (v_fund, p_charity, 'contribution', 10000, 'USD', g1, '2026-01-05Z'),
         (v_fund, p_charity, 'contribution', 5000, 'USD', g2, '2026-01-06Z');

  PERFORM pg_temp.check_that('deposits and the ledger entry that are not there yet are listed',
    pg_temp.found() = 'deposit_missing b1 10000>-, deposit_missing b2 8000>-, deposit_missing b3 -3000>-, grant_ledger ACH-1 14925>-',
    pg_temp.found());
  INSERT INTO public.charity_fiat_ledger_entries (fund_id, charity_id, entry_type, amount_cents, currency, forwarding_grant_id, occurred_at)
  VALUES (v_fund, p_charity, 'grant', 14925, 'USD', v_grant, '2026-01-31Z');

  -- Only an admin
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u_charity, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.admin_get_reconciliation('2026-01');
    PERFORM pg_temp.check_that('others cannot open the page', false);
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.check_that('others cannot open the page', SQLERRM LIKE 'Access denied%', SQLERRM);
  END;
  BEGIN
    PERFORM public.admin_record_processor_deposit('b1', '2026-01-07', 10000, 290, 'BANK-1');
    PERFORM pg_temp.check_that('others cannot enter a deposit', false);
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.check_that('others cannot enter a deposit', SQLERRM LIKE 'Access denied%', SQLERRM);
  END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u_admin, 'role', 'authenticated')::text, true);

  PERFORM public.admin_record_processor_deposit('b1', '2026-01-07', 10000, 290, 'BANK-1');
  v_deposit := public.admin_record_processor_deposit('b2', '2026-01-08', 800, 232, 'BANK-2');
  PERFORM public.admin_record_processor_deposit('b3', '2026-01-09', -3000, 0, 'BANK-3');
  PERFORM pg_temp.check_that('a mistyped deposit is caught', pg_temp.found() = 'deposit_amount b2 8000>800', pg_temp.found());
  BEGIN
    PERFORM public.admin_record_processor_deposit('b2', '2026-01-08', 8000, 232, 'BANK-2');
    PERFORM pg_temp.check_that('a batch has one deposit', false);
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.check_that('a batch has one deposit', SQLERRM LIKE '%already recorded', SQLERRM);
  END;
  PERFORM public.admin_void_processor_deposit(v_deposit);
  PERFORM public.admin_record_processor_deposit('b2', '2026-01-08', 8000, 232, 'BANK-2');
  PERFORM pg_temp.check_that('a complete month has no differences', pg_temp.found() = 'none', pg_temp.found());

  -- The page
  v_page := public.admin_get_reconciliation('2026-01');
  PERFORM pg_temp.check_that('totals', v_page->'totals' = '{"charged_cents":18000,"refunded_cents":3000}', (v_page->'totals')::text);
  PERFORM pg_temp.check_that('batches with deposits', jsonb_array_length(v_page->'batches') = 3
    AND (v_page#>>'{batches,1,net_cents}')::bigint = 7768, (v_page->'batches')::text);
  PERFORM pg_temp.check_that('one line for the charity', jsonb_array_length(v_page->'charities') = 1
    AND v_page->'charities'->0 @> '{"received_cents":18000,"refunded_cents":3000,"disputed_cents":0,"fees_cents":75,"granted_cents":14925}',
    (v_page->'charities')::text);
  PERFORM pg_temp.check_that('another month is empty',
    public.admin_get_reconciliation('2026-02') @> '{"differences":[],"batches":[],"charities":[]}');

  -- Planted errors
  PERFORM pg_temp.catches('a charge without a gift',
    $q$SELECT public.record_processor_transactions('helcim', '[{"transaction_id":"rc9","batch_id":null,"kind":"payment","amount_cents":700,"currency":"USD","local_time":"2026-01-10 05:00:00"}]', '2026-03-01Z')$q$,
    'gift_missing rc9 700>-');
  PERFORM pg_temp.catches('a gift with another amount',
    $q$UPDATE public.fiat_donations SET amount_cents = 3001 WHERE transaction_id = 'rc3'$q$, 'gift_amount rc3 3000>3001');
  PERFORM pg_temp.catches('a gift that was never charged',
    format($q$INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, processor, transaction_id, created_at)
      VALUES (%L, 900, 'USD', 'completed', 'helcim', 'rc8', '2026-01-12Z')$q$, p_charity), 'payment_missing rc8 900>-');
  PERFORM pg_temp.catches('a refund we did not record',
    $q$UPDATE public.fiat_refunds SET status = 'failed' WHERE processor_refund_id = 'rc4'$q$, 'refund_missing rc4 3000>-');
  PERFORM pg_temp.catches('a refund with another amount',
    $q$UPDATE public.fiat_refunds SET amount_cents = 2000 WHERE processor_refund_id = 'rc4'$q$, 'refund_amount rc4 3000>2000');
  PERFORM pg_temp.catches('a refund that Helcim did not make',
    format($q$INSERT INTO public.fiat_refunds (donation_id, amount_cents, currency, reason, status, processor, processor_refund_id, refunded_at)
      VALUES (%L, 100, 'USD', 'test', 'completed', 'helcim', 'rc7', '2026-01-13Z')$q$, g2), 'refund_not_at_processor rc7 100>-');
  PERFORM pg_temp.catches('a transaction of an unknown kind',
    $q$SELECT public.record_processor_transactions('helcim', '[{"transaction_id":"rc6","kind":"other","amount_cents":1,"currency":"USD","local_time":"2026-01-10 05:00:00"}]', '2026-03-01Z')$q$,
    'unknown_transaction rc6 1>-');
  PERFORM pg_temp.catches('a deposit for a batch that does not exist',
    $q$SELECT public.admin_record_processor_deposit('b7', '2026-01-20', 100, 0, 'X')$q$, 'deposit_unknown b7 ->100');
  PERFORM pg_temp.catches('a grant that differs from its gifts',
    format($q$UPDATE public.fiat_forwarding_grant_donations SET is_active = false WHERE donation_id = %L$q$, g2),
    'grant_gifts ACH-1 10000>15000');
  PERFORM pg_temp.catches('a grant of a wrong amount',
    format($q$UPDATE public.fiat_forwarding_grants SET net_grant_cents = 15925 WHERE id = %L$q$, v_grant),
    'grant_ledger ACH-1 15925>14925, grant_net ACH-1 14925>15925');
  PERFORM pg_temp.catches('a ledger grant without a payment',
    format($q$INSERT INTO public.charity_fiat_ledger_entries (fund_id, charity_id, entry_type, amount_cents, currency, external_reference, occurred_at)
      VALUES (%L, %L, 'grant', 500, 'USD', 'HAND', '2026-01-20Z')$q$, v_fund, p_charity), 'ledger_grant_unknown HAND ->500');
  PERFORM pg_temp.catches('a later reading replaces every field',
    $q$SELECT public.record_processor_transactions('helcim', '[{"transaction_id":"rc1","batch_id":"b1","kind":"payment","amount_cents":10000,"currency":"CAD","invoice_number":"GP-9","local_time":"2026-01-05 06:00:00"}]', '2026-03-01Z')$q$,
    'gift_amount rc1 10000>10000');
  PERFORM pg_temp.catches('a batch across two months is compared once, in full',
    $q$WITH moved AS (UPDATE public.processor_transactions SET occurred_at = '2025-12-31 23:00Z' WHERE transaction_id = 'rc2')
       UPDATE public.fiat_donations SET created_at = '2025-12-31 23:00Z' WHERE transaction_id = 'rc2'$q$, 'none');
  PERFORM pg_temp.check_that('planted errors are gone again', pg_temp.found() = 'none', pg_temp.found());

  -- What was not read yet is not called missing
  UPDATE public.processor_syncs SET covered_until = '2026-01-01Z' WHERE processor = 'helcim';
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, processor, transaction_id, created_at)
  VALUES (p_charity, 900, 'USD', 'completed', 'helcim', 'rc8', '2026-01-12Z');
  PERFORM pg_temp.check_that('a gift after the last reading is not a difference', pg_temp.found() = 'none', pg_temp.found());

  PERFORM pg_temp.check_that('tables and server functions are closed to users', NOT EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) r
    WHERE has_table_privilege(r, 'public.processor_transactions', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege(r, 'public.processor_syncs', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege(r, 'public.processor_deposits', 'SELECT,INSERT,UPDATE,DELETE')
       OR has_function_privilege(r, 'public.record_processor_transactions(text,jsonb,timestamptz)', 'EXECUTE')
       OR has_function_privilege(r, 'public.reconciliation_differences(timestamptz,timestamptz)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.admin_get_reconciliation(text)', 'EXECUTE')));
END;
$t$;

SELECT * FROM _rc_results;
ROLLBACK;
