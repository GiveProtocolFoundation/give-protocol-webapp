-- =============================================================================
-- PayPal groundwork checks (migrations 20261223040000 to 20261223040500)
--
-- One transaction, rolled back; nothing persists. Replace the placeholder:
--   :admin_user_id  auth.users.id of an active admin
-- Run as the database owner on a non-production project. Every row of the
-- final SELECT should read PASS.
-- =============================================================================

BEGIN;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':admin_user_id', 'role', 'authenticated')::text, true);

CREATE TEMP TABLE _pp_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _pp_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

DO $t$
DECLARE
  u_verified uuid := gen_random_uuid();
  u_pending  uuid := gen_random_uuid();
  account    uuid;
  acct_pend  uuid;
  page       uuid := gen_random_uuid();
  page_pend  uuid := gen_random_uuid();
  page_open  uuid := gen_random_uuid();
  d_usd uuid; d_eur uuid; d_raw uuid; d_jpy uuid; d_next uuid; d_lost uuid;
  s_old uuid; s_doubt uuid; s_done uuid;
  g1 uuid; g2 uuid;
  v_refund uuid;
  v_row    record;
  r        jsonb;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (u_verified, 'pp-verified@example.invalid'), (u_pending, 'pp-pending@example.invalid');
  -- A sign-up trigger may already have made these profiles.
  INSERT INTO public.profiles (user_id, type) VALUES (u_verified, 'charity'), (u_pending, 'charity')
  ON CONFLICT (user_id) DO UPDATE SET type = 'charity';
  SELECT id INTO account FROM public.profiles WHERE user_id = u_verified;
  SELECT id INTO acct_pend FROM public.profiles WHERE user_id = u_pending;

  INSERT INTO public.charity_profiles (id, ein, name, status, claimed_by) VALUES
    (page, 'PP-000001', 'PP Verified', 'verified', u_verified),
    (page_pend, 'PP-000002', 'PP Pending', 'claimed-pending', u_pending),
    (page_open, 'PP-000003', 'PP Unclaimed', 'unclaimed', NULL);

  -- ---------------------------------------------------------------- identity
  PERFORM pg_temp.check_that('identity: page id resolves to the account',
    public.fiat_charity_account_id(page) = account);
  PERFORM pg_temp.check_that('identity: account id resolves to itself',
    public.fiat_charity_account_id(account) = account);
  PERFORM pg_temp.check_that('identity: a pending claim does not resolve',
    public.fiat_charity_account_id(page_pend) IS NULL);
  PERFORM pg_temp.check_that('identity: an unclaimed page does not resolve',
    public.fiat_charity_account_id(page_open) IS NULL);

  -- ------------------------------------------------------------------ gifts
  -- The processor must be named: there is no default.
  BEGIN
    INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, payment_method, transaction_id)
    VALUES (page, 10000, 'USD', 'completed', 'card', 'pp-none');
    PERFORM pg_temp.check_that('a gift without a processor is refused', false);
  EXCEPTION WHEN not_null_violation THEN
    PERFORM pg_temp.check_that('a gift without a processor is refused', true);
  END;
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, payment_method, transaction_id, created_at, processor)
  VALUES (page, 10000, 'USD', 'completed', 'card', 'pp-usd', now() - interval '40 days', 'paypal') RETURNING id INTO d_usd;

  -- A PayPal card gift: payment_method is card, processor is paypal.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, payment_method, transaction_id, created_at,
    processor, funding_source, settlement_currency, settled_gross_minor, processor_fee_minor, net_minor, exchange_rate)
  VALUES (page, 5000, 'EUR', 'completed', 'card', 'pp-eur', now() - interval '40 days',
    'paypal', 'card', 'USD', 5800, 170, 5630, 1.16) RETURNING id INTO d_eur;
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, payment_method, transaction_id, created_at, processor)
  VALUES (page, 7000, 'EUR', 'completed', 'card', 'pp-raw', now() - interval '40 days', 'paypal') RETURNING id INTO d_raw;
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, payment_method, transaction_id, created_at,
    processor, settlement_currency, settled_gross_minor)
  VALUES (page_open, 3000, 'JPY', 'completed', 'card', 'pp-jpy', now() - interval '40 days', 'paypal', 'USD', 1950) RETURNING id INTO d_jpy;

  BEGIN
    INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, transaction_id, processor)
    VALUES (page, 5000, 'EUR', 'completed', 'pp-eur', 'paypal');
    PERFORM pg_temp.check_that('one gift per payment', false);
  EXCEPTION WHEN unique_violation THEN
    PERFORM pg_temp.check_that('one gift per payment', true);
  END;

  -- ------------------------------------------------------------- forwarding
  SELECT * INTO v_row FROM public.admin_preview_fiat_forwarding_run(now()) p WHERE p.charity_id = account;
  PERFORM pg_temp.check_that('preview: page gifts reach the account in USD, unsettled gift left out',
    v_row.cleared_contributions_cents = 15800 AND v_row.eligible_donation_count = 2 AND v_row.meets_minimum
      AND v_row.charity_name = 'PP Verified', to_jsonb(v_row)::text);

  SELECT * INTO v_row FROM public.admin_preview_fiat_forwarding_run(now()) p WHERE p.charity_id = page_open;
  PERFORM pg_temp.check_that('preview: unclaimed charity is listed but not payable',
    v_row.cleared_contributions_cents = 1950 AND v_row.fund_status = 'unclaimed' AND NOT v_row.meets_minimum
      AND v_row.charity_name = 'PP Unclaimed', to_jsonb(v_row)::text);

  r := public.admin_create_fiat_forwarding_run('PP1', now() - interval '60 days', now());
  SELECT id INTO g1 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid AND charity_id = account;
  PERFORM pg_temp.check_that('run: one grant to the account for 15800',
    (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g1) = 15800);
  PERFORM pg_temp.check_that('run: no grant for the unclaimed charity',
    (SELECT disbursement_status FROM public.fiat_donations WHERE id = d_jpy) = 'pending'
      AND NOT EXISTS (SELECT 1 FROM public.fiat_forwarding_grant_donations WHERE donation_id = d_jpy));
  PERFORM pg_temp.check_that('run: ledger holds the USD value of the euro gift',
    (SELECT amount_cents FROM public.charity_fiat_ledger_entries WHERE donation_id = d_eur) = 5800);
  PERFORM pg_temp.check_that('run: fund is linked to the page',
    (SELECT charity_profile_id FROM public.charity_fiat_funds WHERE charity_id = account) = page);
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'sent', 'ach', 'PP-ACH-1');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'settled');

  -- ---------------------------------------------------------------- refunds
  r := public.admin_process_refund(d_eur, 'duplicate_charge', 'Charged twice');
  PERFORM pg_temp.check_that('refund: PayPal card gift routes to PayPal in euros',
    r->>'processor' = 'paypal' AND r->>'currency' = 'EUR' AND (r->>'amount_cents')::numeric = 5000, r::text);
  v_refund := (r->>'refund_id')::uuid;
  UPDATE public.fiat_refunds SET status = 'completed', refunded_at = now() WHERE id = v_refund;
  r := public.finalize_fiat_refund(v_refund);
  -- 5800 less the 0.5% Platform Fee
  PERFORM pg_temp.check_that('refund: recovery hold is in USD',
    (SELECT currency = 'USD' AND hold_amount_cents = 5771 FROM public.disbursement_holds WHERE refund_id = v_refund), r::text);

  -- --------------------------------------------------------------- disputes
  r := public.record_processor_dispute('paypal', 'PP-D-0', 'not-recorded-yet', 100, 'USD');
  PERFORM pg_temp.check_that('dispute: unknown payment is reported, not stored', (r->>'found')::boolean = false, r::text);

  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, transaction_id, created_at, processor)
  VALUES (page, 20000, 'USD', 'completed', 'pp-next', now() - interval '20 days', 'paypal') RETURNING id INTO d_next;
  r := public.record_processor_dispute('paypal', 'PP-D-1', 'pp-next', 5000, 'USD', 'under_review', 'NOT_RECEIVED', 1500);
  -- 5000 + 1500 fee - 25 Platform Fee
  PERFORM pg_temp.check_that('dispute: hold opened with the fee', (r->>'hold_cents')::bigint = 6475, r::text);
  r := public.record_processor_dispute('paypal', 'PP-D-1', 'pp-next', 5000, 'USD', 'open', NULL, 1500);
  PERFORM pg_temp.check_that('dispute: repeat keeps one hold and does not go backwards',
    (r->>'already_recorded')::boolean
      AND (SELECT count(*) FROM public.fiat_disputes WHERE processor_dispute_id = 'PP-D-1') = 1
      AND (SELECT status FROM public.fiat_disputes WHERE processor_dispute_id = 'PP-D-1') = 'under_review'
      AND (SELECT count(*) FROM public.disbursement_holds h JOIN public.fiat_disputes d ON d.id = h.dispute_id
           WHERE d.processor_dispute_id = 'PP-D-1') = 1, r::text);

  -- Both holds were written against the page id and must net from the account.
  SELECT * INTO v_row FROM public.admin_preview_fiat_forwarding_run(now()) p WHERE p.charity_id = account;
  PERFORM pg_temp.check_that('preview: holds on the page id net from the account',
    v_row.active_dispute_holds_cents = 5771 + 6475 AND v_row.net_eligible_cents = 20000 - 5771 - 6475, to_jsonb(v_row)::text);
  r := public.admin_create_fiat_forwarding_run('PP2', now() - interval '60 days', now(), ARRAY[account]);
  SELECT id INTO g2 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g2, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g2, 'sent', 'ach', 'PP-ACH-2');
  PERFORM public.admin_transition_fiat_forwarding_grant(g2, 'settled');
  PERFORM pg_temp.check_that('run: netted holds post to the account ledger',
    (SELECT count(*) FROM public.charity_fiat_ledger_entries
     WHERE forwarding_grant_id = g2 AND charity_id = account AND entry_type IN ('refund', 'dispute_hold')) = 2);

  r := public.resolve_processor_dispute('paypal', 'PP-D-1', 'resolved_won');
  PERFORM pg_temp.check_that('dispute: won after netting becomes a credit', r->>'hold_status' = 'credit_due', r::text);
  r := public.resolve_processor_dispute('paypal', 'PP-D-1', 'resolved_won');
  PERFORM pg_temp.check_that('dispute: resolving twice is harmless',
    (r->>'already_resolved')::boolean AND NOT (r->>'conflict')::boolean, r::text);
  r := public.resolve_processor_dispute('paypal', 'PP-D-1', 'resolved_lost');
  PERFORM pg_temp.check_that('dispute: a different second outcome is flagged and ignored',
    (r->>'conflict')::boolean
      AND (SELECT status FROM public.fiat_donations WHERE id = d_next) = 'completed', r::text);
  r := public.record_processor_dispute('paypal', 'PP-D-1', 'pp-next', 5000, 'USD');
  PERFORM pg_temp.check_that('dispute: a late event does not reopen it', r->>'status' = 'resolved_won', r::text);
  r := public.resolve_processor_dispute('paypal', 'PP-D-NONE', 'resolved_won');
  PERFORM pg_temp.check_that('dispute: resolving an unknown one reports it', (r->>'found')::boolean = false, r::text);

  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, transaction_id, processor)
  VALUES (page, 5000, 'USD', 'completed', 'pp-lost', 'paypal') RETURNING id INTO d_lost;
  r := public.admin_record_fiat_dispute(d_lost, 5000, 'PP-D-2');
  PERFORM pg_temp.check_that('dispute: admin entry takes the gift''s processor',
    (SELECT processor FROM public.fiat_disputes WHERE id = (r->>'dispute_id')::uuid) = 'paypal', r::text);
  r := public.resolve_processor_dispute('paypal', 'PP-D-2', 'resolved_lost');
  PERFORM pg_temp.check_that('dispute: lost marks the gift refunded',
    (SELECT status FROM public.fiat_donations WHERE id = d_lost) = 'refunded', r::text);

  BEGIN
    PERFORM public.record_processor_dispute('paypal', 'PP-D-3', 'pp-raw', 7000, 'EUR');
    PERFORM pg_temp.check_that('dispute: refused without a USD amount', false);
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.check_that('dispute: refused without a USD amount', SQLERRM LIKE '%no USD settlement%', SQLERRM);
  END;

  -- -------------------------------------------------------------- reporting
  SELECT * INTO v_row FROM public.admin_list_donations(p_search => 'pp-jpy');
  PERFORM pg_temp.check_that('report: yen gift shows its USD value and processor',
    v_row.amount = 3000 AND v_row.amount_usd = 19.50 AND v_row.currency = 'JPY' AND v_row.processor = 'paypal', to_jsonb(v_row)::text);
  SELECT * INTO v_row FROM public.admin_list_donations(p_search => 'pp-raw');
  PERFORM pg_temp.check_that('report: unsettled gift has no USD value', v_row.amount_usd IS NULL, to_jsonb(v_row)::text);
  SELECT * INTO v_row FROM public.admin_donation_summary(now() - interval '41 days', now() - interval '39 days', 'charity') s
  WHERE s.charity_id = page_open;
  PERFORM pg_temp.check_that('report: summary totals USD', v_row.total_amount_usd = 19.50, to_jsonb(v_row)::text);
  PERFORM count(*) FROM public.admin_list_donors();
  PERFORM public.get_admin_dashboard_stats();
  PERFORM count(*) FROM public.admin_donor_activity_report(now() - interval '60 days', now());
  PERFORM count(*) FROM public.admin_platform_health_summary();
  PERFORM count(*) FROM public.get_admin_recent_activity();
  PERFORM public.admin_get_donor_detail(u_verified);
  PERFORM pg_temp.check_that('report: the other admin reports run', true);

  -- -------------------------------------------------------------- checkout
  BEGIN
    INSERT INTO public.checkout_handoffs (token_hash, platform, giving_type, gift_minor) VALUES ('pp-h1', 'ios', 'direct', 500);
    PERFORM pg_temp.check_that('handoff: iOS cannot carry an amount', false);
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.check_that('handoff: iOS cannot carry an amount', true);
  END;

  INSERT INTO public.checkout_sessions (checkout_token, amount, donation_type, donor_email, created_at)
  VALUES ('pp-old', 5, 'one-time', 'x@example.invalid', now() - interval '8 days') RETURNING id INTO s_old;
  INSERT INTO public.checkout_sessions (checkout_token, amount, donation_type, donor_email, state, created_at)
  VALUES ('pp-doubt', 5, 'one-time', 'x@example.invalid', 'capturing', now() - interval '8 days') RETURNING id INTO s_doubt;
  INSERT INTO public.checkout_sessions (checkout_token, amount, donation_type, donor_email, state, created_at)
  VALUES ('pp-done', 5, 'one-time', 'x@example.invalid', 'recorded', now() - interval '8 days') RETURNING id INTO s_done;
  PERFORM public.purge_stale_checkout_data();
  PERFORM pg_temp.check_that('purge: unfinished deleted, in-doubt kept, recorded cleared',
    NOT EXISTS (SELECT 1 FROM public.checkout_sessions WHERE id = s_old)
      AND (SELECT donor_email FROM public.checkout_sessions WHERE id = s_doubt) IS NOT NULL
      AND (SELECT donor_email IS NULL FROM public.checkout_sessions WHERE id = s_done));

  -- ---------------------------------------------------------------- access
  PERFORM pg_temp.check_that('access: clients cannot write gifts or touch checkout tables',
    NOT has_table_privilege('authenticated', 'public.fiat_donations', 'INSERT')
      AND NOT has_table_privilege('authenticated', 'public.fiat_donations', 'UPDATE')
      AND has_table_privilege('authenticated', 'public.fiat_donations', 'SELECT')
      AND NOT has_table_privilege('authenticated', 'public.checkout_sessions', 'SELECT')
      AND NOT has_table_privilege('anon', 'public.checkout_handoffs', 'SELECT')
      AND NOT has_table_privilege('anon', 'public.paypal_webhook_events', 'SELECT'));
  PERFORM pg_temp.check_that('access: clients cannot call the service functions',
    NOT has_function_privilege('authenticated', 'public.record_processor_dispute(text,text,text,bigint,text,text,text,bigint,jsonb)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.resolve_processor_dispute(text,text,text,jsonb)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.close_fiat_dispute(uuid,text)', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'public.fiat_charity_account_id(uuid)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.purge_stale_checkout_data()', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.admin_resolve_fiat_dispute(uuid,text)', 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.admin_list_donations(text,uuid,uuid,text,timestamptz,timestamptz,numeric,numeric,boolean,int,int)', 'EXECUTE'));
END
$t$;

SELECT * FROM _pp_results;

ROLLBACK;
