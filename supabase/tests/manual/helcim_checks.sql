-- =============================================================================
-- Helcim gift and refund checks (migration 20261230010000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on
-- a non-production project. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _he_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _he_results
  VALUES (p_test, CASE WHEN p_ok THEN 'PASS' ELSE 'FAIL' || COALESCE(': ' || p_detail, '') END);
$$;

CREATE FUNCTION pg_temp.check_raises(p_test text, p_sql text, p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  PERFORM pg_temp.check_that(p_test, false, 'no error');
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.check_that(p_test, SQLERRM LIKE '%' || p_message || '%', SQLERRM);
END;
$$;

DO $t$
DECLARE
  s_gift uuid;
  s_two  uuid;
  s_bare uuid;
  v_gift uuid;
  v_wait uuid;
  g      public.fiat_donations%ROWTYPE;
  r      jsonb;
  again  jsonb;
  v_call text := $q$SELECT public.record_helcim_gift(%L, %L, 'HE-TX-X', %s, %L)$q$;
BEGIN
  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, fee_cover_minor, total_minor, cover_fees, giving_type, invoice_number,
    donor_name, donor_email, donor_address, consent_version, consent_locale, consented_at)
  VALUES ('he-gift', 'helcim', 'one-time', 102.82, 'USD', 10000, 282, 10282, true, 'direct', 'GP-HE-1',
    'HE Guest', 'he-guest@example.invalid', '"0xabc"'::jsonb, 'v1', 'es', '2026-12-30T00:00:00Z')
  RETURNING id INTO s_gift;
  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, total_minor, giving_type, invoice_number, donor_email, consent_version, consent_locale)
  VALUES ('he-two', 'helcim', 'one-time', 20, 'USD', 2000, 2000, 'direct', 'GP-HE-2',
    'he-two@example.invalid', 'v1', 'en')
  RETURNING id INTO s_two;
  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, total_minor, invoice_number, donor_email)
  VALUES ('he-bare', 'helcim', 'one-time', 10, 'USD', 1000, 1000, 'GP-HE-3', 'he-bare@example.invalid')
  RETURNING id INTO s_bare;

  -- ---------------------------------------------------------------- recording
  r := public.record_helcim_gift(s_gift, 'GP-HE-1', 'HE-TX-1', 10282, 'usd', 'Visa', '1111');
  v_gift := (r ->> 'donation_id')::uuid;
  SELECT * INTO g FROM public.fiat_donations WHERE id = v_gift;
  PERFORM pg_temp.check_that('record: the gift is created', (r ->> 'created')::boolean);
  PERFORM pg_temp.check_that('record: amount, processor, invoice and card',
    g.amount_cents = 10282 AND g.currency = 'USD' AND g.fee_covered AND g.processor = 'helcim'
    AND g.processor_order_id = 'GP-HE-1' AND g.payment_method = 'card' AND g.card_last_four = '1111'
    AND g.donor_address = '0xabc');
  PERFORM pg_temp.check_that('record: counts as US dollars without a settlement',
    public.fiat_usd_cents(g.amount_cents, g.currency, g.settled_gross_minor, g.settlement_currency) = 10282);
  PERFORM pg_temp.check_that('record: the consent is tied to the email and keeps its time',
    (SELECT c.donor_email = 'he-guest@example.invalid' AND c.locale = 'es' AND c.consented_at = '2026-12-30T00:00:00Z'
     FROM public.donation_consents c WHERE c.donation_ref = 'HE-TX-1'));
  PERFORM pg_temp.check_that('record: the session is recorded',
    (SELECT state = 'recorded' AND validated FROM public.checkout_sessions WHERE id = s_gift));

  again := public.record_helcim_gift(s_gift, 'GP-HE-1', 'HE-TX-1', 10282, 'USD');
  PERFORM pg_temp.check_that('repeat: same gift, one consent',
    again ->> 'donation_id' = r ->> 'donation_id' AND NOT (again ->> 'created')::boolean
    AND (SELECT count(*) FROM public.donation_consents WHERE donation_ref = 'HE-TX-1') = 1);

  -- ----------------------------------------------------------------- refusals
  PERFORM pg_temp.check_raises('refuse: a second payment for a recorded session',
    format(v_call, s_gift, 'GP-HE-1', 10282, 'USD'), 'second payment for invoice GP-HE-1');
  PERFORM pg_temp.check_that('refuse: the second payment leaves one gift',
    (SELECT count(*) FROM public.fiat_donations WHERE checkout_session_id = s_gift) = 1);
  PERFORM pg_temp.check_raises('refuse: wrong amount', format(v_call, s_bare, 'GP-HE-3', 999, 'USD'), 'does not match');
  PERFORM pg_temp.check_raises('refuse: wrong currency', format(v_call, s_bare, 'GP-HE-3', 1000, 'CAD'), 'does not match');
  PERFORM pg_temp.check_raises('refuse: wrong invoice', format(v_call, s_bare, 'GP-HE-1', 1000, 'USD'), 'does not belong');
  PERFORM pg_temp.check_raises('refuse: no consent', format(v_call, s_bare, 'GP-HE-3', 1000, 'USD'), 'no recorded consent');

  -- ------------------------------------------------------------------ refunds
  PERFORM pg_temp.check_that('refund: an unknown gift is not found',
    NOT (public.record_helcim_refund('GP-NONE', NULL, 'HE-RF-0', 100, 'USD') ->> 'found')::boolean);

  -- An admin's refund is still waiting when the webhook reports it.
  INSERT INTO public.fiat_refunds (donation_id, amount_cents, currency, reason, refund_category, status, processor)
  VALUES (v_gift, 10282, 'USD', 'twice', 'duplicate_charge', 'processing', 'helcim') RETURNING id INTO v_wait;
  r := public.record_helcim_refund('GP-HE-1', NULL, 'HE-RF-1', 10282, 'USD');
  PERFORM pg_temp.check_that('refund: the webhook completes the waiting refund',
    (r ->> 'refund_id')::uuid = v_wait AND (r ->> 'completed_now')::boolean
    AND NOT (r ->> 'partial')::boolean AND r ->> 'original_transaction_id' = 'HE-TX-1');
  again := public.record_helcim_refund(NULL, 'HE-TX-1', 'HE-RF-1', 10282, 'USD', v_wait);
  PERFORM pg_temp.check_that('refund: the admin page finds it done',
    (again ->> 'refund_id')::uuid = v_wait AND NOT (again ->> 'completed_now')::boolean
    AND (SELECT count(*) FROM public.fiat_refunds WHERE donation_id = v_gift) = 1);
  PERFORM pg_temp.check_that('refund: the whole gift went back',
    (SELECT status = 'refunded' AND refunded_minor = 10282 FROM public.fiat_donations WHERE id = v_gift));

  -- Part of a gift, refunded in the Helcim account.
  PERFORM public.record_helcim_gift(s_two, 'GP-HE-2', 'HE-TX-2', 2000, 'USD');
  r := public.record_helcim_refund('GP-HE-2', NULL, 'HE-RF-2', 500, 'USD');
  PERFORM pg_temp.check_that('refund: part of a gift stays part',
    (r ->> 'partial')::boolean AND r ->> 'donor_email' = 'he-two@example.invalid'
    AND (SELECT status = 'completed' AND refunded_minor = 500 FROM public.fiat_donations WHERE transaction_id = 'HE-TX-2'));

  -- ------------------------------------------------------------------- alerts
  UPDATE public.checkout_sessions SET state = 'capturing', created_at = now() - interval '2 days' WHERE id = s_bare;
  PERFORM public.claim_paypal_event('helcim:he-msg', 'cardTransaction', '987');
  UPDATE public.paypal_webhook_events SET status = 'failed', received_at = now() - interval '2 hours'
  WHERE event_id = 'helcim:he-msg';
  PERFORM pg_temp.check_that('alert: a payment in doubt names its invoice', EXISTS (
    SELECT 1 FROM public.fiat_payment_alerts() a
    WHERE a.entity_id = s_bare AND a.description LIKE '%Helcim invoice GP-HE-3) is still capturing'));
  PERFORM pg_temp.check_that('alert: a failed event names Helcim and the transaction', EXISTS (
    SELECT 1 FROM public.fiat_payment_alerts() a
    WHERE a.title = 'Helcim Event Not Applied' AND a.description LIKE '%(transaction 987)%'));

  -- ------------------------------------------------------------------- access
  PERFORM pg_temp.check_that('access: only the service role may call the functions',
    NOT has_function_privilege('authenticated', 'public.record_helcim_gift(uuid,text,text,bigint,text,text,text,text,text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.record_helcim_refund(text,text,text,bigint,text,uuid,jsonb)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.record_helcim_gift(uuid,text,text,bigint,text,text,text,text,text)', 'EXECUTE'));
END;
$t$;

SELECT result, test FROM _he_results ORDER BY result DESC, test;

ROLLBACK;
