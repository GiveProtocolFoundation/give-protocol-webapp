-- =============================================================================
-- PayPal refund, dispute and webhook checks (migrations 20261223060000-060200)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :admin_user_id       auth.users.id of an active admin
--   :charity_profile_id  profiles.id of a charity with no pending gifts or holds
-- Run as the database owner on a non-production project. Every row of the final
-- SELECT should read PASS.
-- =============================================================================

BEGIN;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':admin_user_id', 'role', 'authenticated')::text, true);

CREATE TEMP TABLE _rf_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _rf_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

-- A USD gift recorded from PayPal 40 days ago.
CREATE FUNCTION pg_temp.add_gift(p_capture text, p_minor bigint DEFAULT 10000)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status,
    payment_method, processor, transaction_id, donor_email, created_at)
  VALUES (':charity_profile_id', p_minor, 'USD', 'completed', 'pending', 'card', 'paypal', p_capture,
    'rf@example.invalid', now() - interval '40 days')
  RETURNING id;
$$;

-- Forward everything that is ready and return the net amount.
CREATE FUNCTION pg_temp.forward(p_label text)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  r jsonb;
  g record;
BEGIN
  r := public.admin_create_fiat_forwarding_run(p_label, now() - interval '60 days', now(),
    ARRAY[':charity_profile_id'::uuid], '{}'::jsonb);
  SELECT id, net_grant_cents INTO g FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'sent', 'ach', p_label);
  PERFORM public.admin_transition_fiat_forwarding_grant(g.id, 'settled');
  RETURN g.net_grant_cents;
END;
$$;

-- What the charity still owes, less what it is owed.
CREATE FUNCTION pg_temp.owed()
RETURNS bigint LANGUAGE sql AS $$
  SELECT COALESCE(SUM(CASE status WHEN 'active' THEN hold_amount_cents
                                  WHEN 'credit_due' THEN -hold_amount_cents ELSE 0 END), 0)::bigint
  FROM public.disbursement_holds WHERE charity_id = ':charity_profile_id';
$$;

DO $t$
DECLARE
  g    uuid;
  g2   uuid;
  f    public.fiat_donations%ROWTYPE;
  r    jsonb;
  r2   jsonb;
  v_n  bigint;
  v_id uuid;
  v_claim text;
  v_first boolean;
  v_again boolean;
BEGIN
  -- ------------------------------------------------------ webhook events
  PERFORM pg_temp.check_that('new event is claimed',
    public.claim_paypal_event('RF-WH-1', 'T', 'X') = 'claimed');
  PERFORM pg_temp.check_that('running event is busy',
    public.claim_paypal_event('RF-WH-1', 'T', 'X') = 'busy');
  UPDATE public.paypal_webhook_events SET claimed_at = now() - interval '6 minutes' WHERE event_id = 'RF-WH-1';
  v_claim := public.claim_paypal_event('RF-WH-1', 'T', 'X');
  PERFORM pg_temp.check_that('abandoned event is claimed again', v_claim = 'claimed'
    AND (SELECT attempts FROM public.paypal_webhook_events WHERE event_id = 'RF-WH-1') = 2);
  UPDATE public.paypal_webhook_events SET status = 'failed' WHERE event_id = 'RF-WH-1';
  PERFORM pg_temp.check_that('failed event is claimed again',
    public.claim_paypal_event('RF-WH-1', 'T', 'X') = 'claimed');
  UPDATE public.paypal_webhook_events SET status = 'processed' WHERE event_id = 'RF-WH-1';
  PERFORM pg_temp.check_that('processed event is done',
    public.claim_paypal_event('RF-WH-1', 'T', 'X') = 'done');

  -- ------------------------------------------------------ partial refunds before the grant
  g := pg_temp.add_gift('RF-1');
  r := public.record_paypal_refund('RF-1', 'RF-R1', 3000, 'USD', 'completed');
  SELECT * INTO f FROM public.fiat_donations WHERE id = g;
  PERFORM pg_temp.check_that('partial refund keeps the gift completed',
    f.status = 'completed' AND f.refunded_minor = 3000 AND (r->>'partial')::boolean
    AND (r->>'completed_now')::boolean, r::text);
  PERFORM pg_temp.check_that('partial refund holds the part less the platform fee',
    pg_temp.owed() = 2985, pg_temp.owed()::text);
  r := public.record_paypal_refund('RF-1', 'RF-R1', 3000, 'USD', 'completed');
  PERFORM pg_temp.check_that('repeated refund changes nothing',
    NOT (r->>'completed_now')::boolean AND pg_temp.owed() = 2985
    AND (SELECT count(*) FROM public.fiat_refunds WHERE donation_id = g) = 1, r::text);
  r := public.record_paypal_refund('RF-1', 'RF-R1', 3000, 'USD', 'failed');
  PERFORM pg_temp.check_that('late failure does not undo a completed refund',
    (r->>'conflict')::boolean
    AND (SELECT status FROM public.fiat_refunds WHERE donation_id = g) = 'completed', r::text);
  v_n := pg_temp.forward('RF-RUN-1');
  PERFORM pg_temp.check_that('partly refunded gift is forwarded less the refund',
    v_n = 7015 AND pg_temp.owed() = 0, v_n::text);

  -- the rest, after the grant
  r := public.admin_process_refund(g, 'duplicate_charge', 'Charged twice');
  PERFORM pg_temp.check_that('admin refund covers what is left',
    (r->>'success')::boolean AND (r->>'amount_cents')::bigint = 7000, r::text);
  v_id := (r->>'refund_id')::uuid;
  UPDATE public.fiat_refunds SET status = 'processing' WHERE id = v_id;
  r2 := public.admin_process_refund(g, 'duplicate_charge', 'Charged twice');
  PERFORM pg_temp.check_that('unanswered refund is resumed with its id',
    (r2->>'resumed')::boolean AND (r2->>'refund_id')::uuid = v_id, r2::text);
  r := public.record_paypal_refund('RF-1', 'RF-R2', 7000, 'USD', 'processing', v_id);
  PERFORM pg_temp.check_that('pending refund is processing, without a hold',
    (r->>'refund_id')::uuid = v_id AND NOT (r->>'completed_now')::boolean AND pg_temp.owed() = 0
    AND public.fiat_refund_in_progress(g), r::text);
  r2 := public.admin_process_refund(g, 'duplicate_charge', 'Charged twice');
  PERFORM pg_temp.check_that('pending refund blocks another',
    NOT (r2->>'success')::boolean, r2::text);
  r := public.record_paypal_refund('RF-1', 'RF-R2', 7000, 'USD', 'completed');
  SELECT * INTO f FROM public.fiat_donations WHERE id = g;
  PERFORM pg_temp.check_that('full refund after the grant is recovered',
    f.status = 'refunded' AND f.refunded_minor = 10000 AND pg_temp.owed() = 6965
    AND NOT (r->>'partial')::boolean, pg_temp.owed()::text);
  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  -- ------------------------------------------------------ all returned before the grant
  g := pg_temp.add_gift('RF-2');
  PERFORM public.record_paypal_refund('RF-2', 'RF-R3', 4000, 'USD', 'completed');
  PERFORM public.record_paypal_refund('RF-2', 'RF-R4', 6000, 'USD', 'completed');
  PERFORM pg_temp.check_that('two partial refunds of an ungranted gift leave no debt',
    pg_temp.owed() = 0 AND (SELECT status FROM public.fiat_donations WHERE id = g) = 'refunded',
    pg_temp.owed()::text);

  g := pg_temp.add_gift('RF-3');
  PERFORM public.record_paypal_refund('RF-3', 'RF-R5', 2000, 'USD', 'completed');
  g2 := pg_temp.add_gift('RF-4');
  UPDATE public.fiat_donations SET created_at = now() WHERE id = g;
  PERFORM pg_temp.forward('RF-RUN-2');
  UPDATE public.fiat_donations SET created_at = now() - interval '40 days', disbursement_status = 'pending' WHERE id = g;
  IF NOT public.fiat_donation_is_granted(g) THEN
    PERFORM public.record_paypal_refund('RF-3', 'RF-R6', 8000, 'USD', 'completed');
    PERFORM pg_temp.check_that('hold netted from other gifts is paid back',
      pg_temp.owed() = -1990, pg_temp.owed()::text);
  ELSE
    PERFORM pg_temp.check_that('hold netted from other gifts is paid back', false, 'gift was granted');
  END IF;
  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  -- ------------------------------------------------------ disputes
  g := pg_temp.add_gift('RF-5');
  r := public.record_processor_dispute('paypal', 'RF-D1', 'RF-5', 10000, 'USD', 'open', 'x', 0, NULL);
  PERFORM pg_temp.check_that('dispute without a fee holds the gift', pg_temp.owed() = 9950, pg_temp.owed()::text);
  PERFORM public.record_processor_dispute('paypal', 'RF-D1', 'RF-5', 10000, 'USD', 'under_review', 'x', 1500, NULL);
  PERFORM public.record_processor_dispute('paypal', 'RF-D1', 'RF-5', 10000, 'USD', 'under_review', 'x', 1500, NULL);
  PERFORM pg_temp.check_that('fee reported later is added once', pg_temp.owed() = 11450, pg_temp.owed()::text);
  PERFORM public.resolve_processor_dispute('paypal', 'RF-D1', 'resolved_lost');
  PERFORM pg_temp.check_that('dispute lost before the grant costs only the fee',
    pg_temp.owed() = 1500 AND (SELECT status FROM public.fiat_donations WHERE id = g) = 'refunded',
    pg_temp.owed()::text);
  r := public.resolve_processor_dispute('paypal', 'RF-D1', 'resolved_won');
  PERFORM pg_temp.check_that('changed outcome is reported, not applied',
    (r->>'conflict')::boolean AND pg_temp.owed() = 1500, r::text);
  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  g := pg_temp.add_gift('RF-6');
  PERFORM pg_temp.forward('RF-RUN-3');
  PERFORM public.record_processor_dispute('paypal', 'RF-D2', 'RF-6', 10000, 'USD', 'open', 'x', 1500, NULL);
  PERFORM public.record_paypal_refund('RF-6', 'RF-R7', 10000, 'USD', 'completed');
  PERFORM pg_temp.check_that('refund during a dispute adds no second hold',
    pg_temp.owed() = 11450, pg_temp.owed()::text);
  r := public.resolve_processor_dispute('paypal', 'RF-D2', 'resolved_won');
  PERFORM pg_temp.check_that('dispute refunded meanwhile ends as settled',
    r->>'status' = 'resolved_settled' AND pg_temp.owed() = 11450, r::text);
  r := public.resolve_processor_dispute('paypal', 'RF-D2', 'resolved_won');
  PERFORM pg_temp.check_that('repeating that outcome is no conflict', NOT (r->>'conflict')::boolean, r::text);
  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  g := pg_temp.add_gift('RF-7');
  PERFORM pg_temp.forward('RF-RUN-4');
  PERFORM public.record_paypal_refund('RF-7', 'RF-R8', 4000, 'USD', 'completed');
  PERFORM public.record_processor_dispute('paypal', 'RF-D3', 'RF-7', 10000, 'USD', 'open', 'x', 0, NULL);
  PERFORM pg_temp.check_that('refund then dispute never holds more than the gift',
    pg_temp.owed() = 9950, pg_temp.owed()::text);
  PERFORM public.flag_processor_dispute('paypal', 'RF-D3', 'RESOLVED_WITH_PAYOUT');
  PERFORM pg_temp.check_that('dispute to review is in the admin alerts',
    EXISTS (SELECT 1 FROM public.admin_collect_alerts() a WHERE a.alert_type = 'dispute_review'));
  PERFORM public.resolve_processor_dispute('paypal', 'RF-D3', 'resolved_won');
  PERFORM pg_temp.check_that('dispute won releases only its own hold',
    pg_temp.owed() = 3980, pg_temp.owed()::text);

  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  -- started before the dispute, completed during it
  g := pg_temp.add_gift('RF-10');
  PERFORM pg_temp.forward('RF-RUN-5');
  PERFORM public.record_paypal_refund('RF-10', 'RF-R12', 10000, 'USD', 'processing');
  UPDATE public.fiat_refunds SET created_at = now() - interval '2 days' WHERE donation_id = g;
  PERFORM public.record_processor_dispute('paypal', 'RF-D4', 'RF-10', 10000, 'USD', 'open', 'x', 1500, NULL);
  PERFORM public.record_paypal_refund('RF-10', 'RF-R12', 10000, 'USD', 'completed');
  PERFORM pg_temp.check_that('refund started before a dispute and completed during it is held once',
    pg_temp.owed() = 11450, pg_temp.owed()::text);
  r := public.resolve_processor_dispute('paypal', 'RF-D4', 'resolved_won');
  PERFORM pg_temp.check_that('that dispute also ends as settled',
    r->>'status' = 'resolved_settled' AND pg_temp.owed() = 11450, r::text);
  UPDATE public.disbursement_holds SET status = 'credited' WHERE charity_id = ':charity_profile_id';

  -- ------------------------------------------------------ yen, unknown gifts, settlement, alerts
  INSERT INTO public.fiat_donations (amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id)
  VALUES (3000, 'JPY', 'completed', 'pending', 'card', 'paypal', 'RF-8') RETURNING id INTO g;
  v_first := public.set_paypal_settlement('RF-8', '{"settlement_currency":"USD","settled_gross_minor":2000,"processor_fee_minor":90,"net_minor":1910,"exchange_rate":0.0067}');
  v_again := public.set_paypal_settlement('RF-8', '{"settlement_currency":"USD","settled_gross_minor":1}');
  PERFORM pg_temp.check_that('settlement is filled in once', v_first AND NOT v_again
    AND (SELECT settled_gross_minor FROM public.fiat_donations WHERE id = g) = 2000);
  PERFORM public.record_paypal_refund('RF-8', 'RF-R9', 3000, 'JPY', 'completed');
  PERFORM pg_temp.check_that('yen refund counts whole yen',
    (SELECT status = 'refunded' AND refunded_minor = 3000 FROM public.fiat_donations WHERE id = g));
  PERFORM pg_temp.check_that('refund of an unknown payment is reported',
    NOT (public.record_paypal_refund('RF-NONE', 'RF-R10', 1, 'USD', 'completed')->>'found')::boolean);

  g := pg_temp.add_gift('RF-9');
  PERFORM public.record_paypal_refund('RF-9', 'RF-R11', 1000, 'USD', 'failed');
  PERFORM pg_temp.check_that('failed refund leaves the gift and raises an alert',
    (SELECT status = 'completed' AND refunded_minor = 0 FROM public.fiat_donations WHERE id = g)
    AND EXISTS (SELECT 1 FROM public.fiat_payment_alerts() a WHERE a.alert_type = 'refund_failed'));
END
$t$;

INSERT INTO _rf_results
SELECT 'only service_role can run ' || p.oid::regprocedure,
  CASE WHEN has_function_privilege('anon', p.oid, 'EXECUTE')
         OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
         OR NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
       THEN 'FAIL' ELSE 'PASS' END
FROM pg_proc p
WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('claim_paypal_event', 'set_paypal_settlement', 'apply_fiat_gift_reversals',
    'finalize_fiat_refund', 'admin_process_refund', 'record_paypal_refund', 'open_fiat_dispute_hold',
    'resolve_fiat_dispute_hold', 'close_fiat_dispute', 'resolve_processor_dispute',
    'flag_processor_dispute', 'fiat_refund_in_progress', 'fiat_payment_alerts');

SELECT test, result FROM _rf_results;

ROLLBACK;
