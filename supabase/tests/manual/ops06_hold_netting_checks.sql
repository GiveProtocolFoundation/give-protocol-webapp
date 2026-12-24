-- =============================================================================
-- MVP-OPS-06 hold netting checks (migration 20261210010000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :admin_user_id       auth.users.id of an active admin
--   :charity_profile_id  profiles.id of a charity
-- Run as the database owner. Every row of the final SELECT should read PASS.
-- Assumes the charity has no other pending fiat donations or holds.
-- =============================================================================

BEGIN;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':admin_user_id', 'role', 'authenticated')::text, true);

CREATE TEMP TABLE _net_results (test text, result text) ON COMMIT DROP;

DO $t$
DECLARE
  c        uuid := ':charity_profile_id';
  d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; d6 uuid; d7 uuid;
  r        jsonb;
  g1 uuid; g2 uuid; g3 uuid; g4 uuid; g5 uuid;
  v_refund uuid;
  v_hold   uuid;
  v_disp   uuid;
  v_disp2  uuid;
BEGIN
  -- Run 1: a $100 gift is granted and settled.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 10000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d1', now() - interval '40 days') RETURNING id INTO d1;

  r := public.admin_create_fiat_forwarding_run('T1', now() - interval '60 days', now(), ARRAY[c], jsonb_build_object(c::text, 300));
  SELECT id INTO g1 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'sent', 'ach', 'ACH-1');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'settled');

  -- Duplicate charge refunded after the grant: recovery hold of 9950.
  r := public.admin_process_refund(d1, 'duplicate_charge', 'Charged twice');
  v_refund := (r->>'refund_id')::uuid;
  UPDATE public.fiat_refunds SET status = 'completed', refunded_at = now() WHERE id = v_refund;
  r := public.finalize_fiat_refund(v_refund);
  v_hold := (r->>'hold_id')::uuid;

  -- Run 2: a $150 gift; the hold is netted once.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 15000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d2', now() - interval '30 days') RETURNING id INTO d2;
  r := public.admin_create_fiat_forwarding_run('T2', now() - interval '60 days', now(), ARRAY[c], jsonb_build_object(c::text, 300));
  SELECT id INTO g2 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;

  INSERT INTO _net_results VALUES ('run nets the hold: 15000 - 300 - 9950',
    CASE WHEN (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g2) = 4750
          AND (SELECT status FROM public.disbursement_holds WHERE id = v_hold) = 'applied'
          AND (SELECT netted_grant_id FROM public.disbursement_holds WHERE id = v_hold) = g2
         THEN 'PASS' ELSE 'FAIL' END);

  -- Run 3 while run 2 is in flight: the same hold is not netted again.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 20000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d3', now() - interval '20 days') RETURNING id INTO d3;
  r := public.admin_create_fiat_forwarding_run('T3', now() - interval '60 days', now(), ARRAY[c], '{}'::jsonb);
  SELECT id INTO g3 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;

  INSERT INTO _net_results VALUES ('hold not netted twice',
    CASE WHEN (SELECT dispute_holds_cents FROM public.fiat_forwarding_grants WHERE id = g3) = 0
          AND (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g3) = 20000
         THEN 'PASS' ELSE 'FAIL' END);

  -- Run 2 fails: the hold is outstanding again.
  PERFORM public.admin_transition_fiat_forwarding_grant(g2, 'failed', NULL, NULL, 'Bank rejected ACH');
  INSERT INTO _net_results VALUES ('failed grant puts the hold back',
    CASE WHEN (SELECT status FROM public.disbursement_holds WHERE id = v_hold) = 'active'
          AND (SELECT netted_grant_id FROM public.disbursement_holds WHERE id = v_hold) IS NULL
         THEN 'PASS' ELSE 'FAIL' END);

  -- Too little to cover the hold: no grant, the money stays held.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 5000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d4', now() - interval '20 days') RETURNING id INTO d4;
  BEGIN
    r := public.admin_create_fiat_forwarding_run('T4a', now() - interval '60 days', now(), ARRAY[c], '{}'::jsonb);
    INSERT INTO _net_results VALUES ('no grant while the hold exceeds the funds', 'FAIL: run created');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _net_results VALUES ('no grant while the hold exceeds the funds',
      CASE WHEN (SELECT status FROM public.disbursement_holds WHERE id = v_hold) = 'active' THEN 'PASS' ELSE 'FAIL' END);
  END;

  -- Enough to cover it: netted and, on settlement, posted to the ledger.
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 10000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d5', now() - interval '20 days') RETURNING id INTO d5;
  r := public.admin_create_fiat_forwarding_run('T4', now() - interval '60 days', now(), ARRAY[c], '{}'::jsonb);
  SELECT id INTO g4 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g4, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g4, 'sent', 'ach', 'ACH-4');
  PERFORM public.admin_transition_fiat_forwarding_grant(g4, 'settled');

  INSERT INTO _net_results VALUES ('settled grant posts the netted refund to the ledger',
    CASE WHEN (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g4) = 15000 - 9950
          AND (SELECT count(*) FROM public.charity_fiat_ledger_entries
               WHERE entry_type = 'refund' AND disbursement_hold_id = v_hold AND amount_cents = 9950 AND forwarding_grant_id = g4) = 1
         THEN 'PASS' ELSE 'FAIL' END);

  -- Dispute on a granted gift (d3 is in run 3): hold = 5000 + 1500 fee - 25 fee held.
  PERFORM public.admin_transition_fiat_forwarding_grant(g3, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g3, 'sent', 'ach', 'ACH-3');
  PERFORM public.admin_transition_fiat_forwarding_grant(g3, 'settled');
  INSERT INTO public.fiat_disputes (donation_id, amount_cents, currency, processor, processor_dispute_id, status)
  VALUES (d3, 5000, 'USD', 'paypal', 'net-disp-1', 'open') RETURNING id INTO v_disp;
  r := public.open_fiat_dispute_hold(v_disp, 1500);
  INSERT INTO _net_results VALUES ('dispute hold = amount + fee - platform fee',
    CASE WHEN (r->>'hold_cents')::bigint = 6475 THEN 'PASS' ELSE 'FAIL: ' || r::text END);
  r := public.open_fiat_dispute_hold(v_disp, 1500);
  INSERT INTO _net_results VALUES ('opening a dispute hold is idempotent',
    CASE WHEN (r->>'already_open')::boolean
          AND (SELECT count(*) FROM public.disbursement_holds WHERE dispute_id = v_disp) = 1
         THEN 'PASS' ELSE 'FAIL' END);

  -- Lost before netting: the hold stands.
  r := public.resolve_fiat_dispute_hold(v_disp, 'resolved_lost');
  INSERT INTO _net_results VALUES ('lost dispute keeps the hold outstanding',
    CASE WHEN r->>'hold_status' = 'active' THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  -- Second dispute: netted, then won, then credited back in the next grant.
  INSERT INTO public.fiat_disputes (donation_id, amount_cents, currency, processor, processor_dispute_id, status)
  VALUES (d5, 2000, 'USD', 'paypal', 'net-disp-2', 'open') RETURNING id INTO v_disp2;
  PERFORM public.open_fiat_dispute_hold(v_disp2, 1500);   -- 2000 + 1500 - 10 = 3490

  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 20000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d6', now() - interval '20 days') RETURNING id INTO d6;
  r := public.admin_create_fiat_forwarding_run('T5', now() - interval '60 days', now(), ARRAY[c], '{}'::jsonb);
  SELECT id INTO g5 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  INSERT INTO _net_results VALUES ('both dispute holds netted: 20000 - 6475 - 3490',
    CASE WHEN (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g5) = 20000 - 6475 - 3490 THEN 'PASS' ELSE 'FAIL' END);
  PERFORM public.admin_transition_fiat_forwarding_grant(g5, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g5, 'sent', 'ach', 'ACH-5');
  PERFORM public.admin_transition_fiat_forwarding_grant(g5, 'settled');

  r := public.resolve_fiat_dispute_hold(v_disp2, 'resolved_won');
  INSERT INTO _net_results VALUES ('won after netting becomes a credit',
    CASE WHEN r->>'hold_status' = 'credit_due' THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (c, 1000, 'USD', 'completed', 'pending', 'card', 'paypal', 'net-d7', now() - interval '20 days') RETURNING id INTO d7;
  r := public.admin_create_fiat_forwarding_run('T6', now() - interval '60 days', now(), ARRAY[c], '{}'::jsonb);
  SELECT id INTO g1 FROM public.fiat_forwarding_grants WHERE run_id = (r->>'run_id')::uuid;
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'approved');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'sent', 'ach', 'ACH-6');
  PERFORM public.admin_transition_fiat_forwarding_grant(g1, 'settled');
  INSERT INTO _net_results VALUES ('credit paid back once and posted as dispute_release',
    CASE WHEN (SELECT net_grant_cents FROM public.fiat_forwarding_grants WHERE id = g1) = 1000 + 3490
          AND (SELECT hold_credits_cents FROM public.fiat_forwarding_grants WHERE id = g1) = 3490
          AND (SELECT count(*) FROM public.charity_fiat_ledger_entries
               WHERE entry_type = 'dispute_release' AND dispute_id = v_disp2 AND amount_cents = 3490) = 1
          AND (SELECT status FROM public.disbursement_holds WHERE dispute_id = v_disp2) = 'credited'
         THEN 'PASS' ELSE 'FAIL' END);

  -- Won before netting: released, nothing netted. (v_disp's hold is still active from 'lost',
  -- so use a fresh dispute.)
  INSERT INTO public.fiat_disputes (donation_id, amount_cents, currency, processor, processor_dispute_id, status)
  VALUES (d6, 1000, 'USD', 'paypal', 'net-disp-3', 'open') RETURNING id INTO v_disp;
  PERFORM public.open_fiat_dispute_hold(v_disp, 0);
  r := public.resolve_fiat_dispute_hold(v_disp, 'resolved_won');
  INSERT INTO _net_results VALUES ('won before netting releases the hold',
    CASE WHEN r->>'hold_status' = 'released' THEN 'PASS' ELSE 'FAIL: ' || r::text END);
END
$t$;

-- Failed grants are not "granted" for refund purposes.
INSERT INTO _net_results
SELECT 'failed grant does not count as granted',
  CASE WHEN NOT public.fiat_donation_is_granted((SELECT id FROM public.fiat_donations WHERE transaction_id = 'net-d2'))
       THEN 'PASS' ELSE 'FAIL' END;

INSERT INTO _net_results
SELECT 'only service_role can open or resolve dispute holds',
  CASE WHEN NOT has_function_privilege('authenticated', 'public.open_fiat_dispute_hold(uuid,bigint)', 'EXECUTE')
        AND NOT has_function_privilege('authenticated', 'public.resolve_fiat_dispute_hold(uuid,text)', 'EXECUTE')
       THEN 'PASS' ELSE 'FAIL' END;

SELECT test, result FROM _net_results;

ROLLBACK;
