-- =============================================================================
-- MVP-OPS-06 admin chargeback checks (migration 20261210020000)
--
-- One transaction, rolled back; nothing persists. Replace the placeholders:
--   :admin_user_id       auth.users.id of an active admin
--   :charity_profile_id  profiles.id of a charity
-- Run as the database owner. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _disp_results (test text, result text) ON COMMIT DROP;

-- As a non-admin the RPC is refused.
SELECT set_config('request.jwt.claims',
  json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

DO $t$
BEGIN
  PERFORM public.admin_record_fiat_dispute(gen_random_uuid(), 100, 'x');
  INSERT INTO _disp_results VALUES ('non-admin refused', 'FAIL');
EXCEPTION WHEN OTHERS THEN
  INSERT INTO _disp_results VALUES ('non-admin refused',
    CASE WHEN SQLERRM LIKE 'Access denied%' THEN 'PASS' ELSE 'FAIL: ' || SQLERRM END);
END
$t$;

SELECT set_config('request.jwt.claims',
  json_build_object('sub', ':admin_user_id', 'role', 'authenticated')::text, true);

DO $t$
DECLARE
  d uuid;
  r jsonb;
  disp uuid;
BEGIN
  INSERT INTO public.fiat_donations (charity_id, amount_cents, currency, status, disbursement_status, payment_method, processor, transaction_id, created_at)
  VALUES (':charity_profile_id', 10000, 'USD', 'completed', 'settled', 'card', 'paypal', 'disp-d1', now() - interval '30 days')
  RETURNING id INTO d;

  -- Chargeback: 10000 + 1500 fee - 50 Platform Fee = 11450
  r := public.admin_record_fiat_dispute(d, 10000, 'HC-123', 'fraud', 1500);
  disp := (r->>'dispute_id')::uuid;
  INSERT INTO _disp_results VALUES ('chargeback recorded with PPA 9.5(e) hold',
    CASE WHEN (r->>'hold_cents')::bigint = 11450
          AND (SELECT processor FROM public.fiat_disputes WHERE id = disp) = 'paypal'
         THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  r := public.admin_record_fiat_dispute(d, 10000, 'HC-123', 'fraud', 1500);
  INSERT INTO _disp_results VALUES ('recording twice is idempotent',
    CASE WHEN (r->>'already_recorded')::boolean
          AND (SELECT count(*) FROM public.disbursement_holds WHERE dispute_id = disp) = 1
         THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  BEGIN
    PERFORM public.admin_record_fiat_dispute(d, 20000, 'HC-999');
    INSERT INTO _disp_results VALUES ('amount above donation refused', 'FAIL');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _disp_results VALUES ('amount above donation refused', 'PASS');
  END;

  r := public.admin_resolve_fiat_dispute(disp, 'resolved_lost');
  INSERT INTO _disp_results VALUES ('lost: hold stands, donation refunded',
    CASE WHEN r->>'hold_status' = 'active'
          AND (SELECT status FROM public.fiat_donations WHERE id = d) = 'refunded'
          AND (SELECT status FROM public.fiat_disputes WHERE id = disp) = 'resolved_lost'
         THEN 'PASS' ELSE 'FAIL: ' || r::text END);

  BEGIN
    PERFORM public.admin_resolve_fiat_dispute(disp, 'resolved_won');
    INSERT INTO _disp_results VALUES ('resolved dispute cannot be resolved again', 'FAIL');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO _disp_results VALUES ('resolved dispute cannot be resolved again', 'PASS');
  END;
END
$t$;

INSERT INTO _disp_results
SELECT 'minimum donation is USD 5',
  CASE WHEN (SELECT value FROM public.platform_config WHERE key = 'min_donation_usd') = '5'::jsonb
       THEN 'PASS' ELSE 'FAIL' END;

SELECT test, result FROM _disp_results;

ROLLBACK;
