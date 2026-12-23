-- =============================================================================
-- PayPal gift recording checks (migration 20261223050000)
--
-- One transaction, rolled back; nothing persists. Run as the database owner on
-- a non-production project. Every row of the final SELECT should read PASS.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _pr_results (test text, result text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.check_that(p_test text, p_ok boolean, p_detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _pr_results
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
  u_donor  uuid := gen_random_uuid();
  v_donor  uuid;
  s_user   uuid;
  s_guest  uuid;
  s_bare   uuid;
  h_old    uuid;
  g        public.fiat_donations%ROWTYPE;
  c        public.donation_consents%ROWTYPE;
  r        jsonb;
  again    jsonb;
  v_waits  integer[];
  v_call   text := $q$SELECT public.record_paypal_gift(%L, %L, 'PR-CAP-X', %s, %L)$q$;
BEGIN
  INSERT INTO auth.users (id, email) VALUES (u_donor, 'pr-donor@example.invalid');
  INSERT INTO public.profiles (user_id, type) VALUES (u_donor, 'donor')
  ON CONFLICT (user_id) DO UPDATE SET type = 'donor';
  SELECT id INTO v_donor FROM public.profiles WHERE user_id = u_donor;

  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, fee_cover_minor, total_minor, cover_fees, giving_type, paypal_order_id,
    donor_id, donor_name, donor_email, donor_address, consent_version, consent_locale, consented_at)
  VALUES ('pr-user', 'paypal', 'one-time', 102.75, 'EUR', 10000, 275, 10275, true, 'direct', 'PR-ORDER-1',
    v_donor, 'PR Donor', 'pr-receipts@example.invalid', '"0xabc"'::jsonb, 'v1', 'es', '2026-12-23T00:00:00Z')
  RETURNING id INTO s_user;
  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, fee_cover_minor, total_minor, cover_fees, giving_type, paypal_order_id,
    donor_name, donor_email, consent_version, consent_locale, consented_at)
  VALUES ('pr-guest', 'paypal', 'one-time', 3000, 'JPY', 3000, 0, 3000, false, 'direct', 'PR-ORDER-2',
    'PR Guest', 'pr-guest@example.invalid', 'v1', 'en', now())
  RETURNING id INTO s_guest;
  INSERT INTO public.checkout_sessions (checkout_token, provider, donation_type, amount, currency,
    gift_minor, total_minor, paypal_order_id, donor_email)
  VALUES ('pr-bare', 'paypal', 'one-time', 10, 'USD', 1000, 1000, 'PR-ORDER-3', 'pr-bare@example.invalid')
  RETURNING id INTO s_bare;

  -- ---------------------------------------------------------------- recording
  r := public.record_paypal_gift(s_user, 'PR-ORDER-1', 'PR-CAP-1', 10275, 'eur', 'google_pay', 'VISA', '1111',
    '{"settlement_currency":"USD","settled_gross_minor":11303,"processor_fee_minor":300,"net_minor":11003,"exchange_rate":1.1}');
  SELECT * INTO g FROM public.fiat_donations WHERE id = (r ->> 'donation_id')::uuid;
  SELECT * INTO c FROM public.donation_consents WHERE donation_ref = 'PR-CAP-1';

  PERFORM pg_temp.check_that('record: the gift is created', (r ->> 'created')::boolean);
  PERFORM pg_temp.check_that('record: donor, email and wallet come from the session',
    g.donor_id = v_donor AND g.donor_email = 'pr-receipts@example.invalid' AND g.donor_address = '0xabc');
  PERFORM pg_temp.check_that('record: amount, fee cover and processor',
    g.amount_cents = 10275 AND g.currency = 'EUR' AND g.fee_covered AND g.processor = 'paypal');
  PERFORM pg_temp.check_that('record: a wallet card counts as a card gift',
    g.payment_method = 'card' AND g.funding_source = 'google_pay' AND g.card_last_four = '1111');
  PERFORM pg_temp.check_that('record: settlement is stored',
    g.settled_gross_minor = 11303 AND g.net_minor = 11003 AND g.exchange_rate = 1.1);
  PERFORM pg_temp.check_that('record: the consent keeps its time and belongs to the user',
    c.user_id = u_donor AND c.donor_email IS NULL AND c.locale = 'es'
    AND c.consented_at = '2026-12-23T00:00:00Z');
  PERFORM pg_temp.check_that('record: the session is recorded',
    (SELECT state = 'recorded' AND validated FROM public.checkout_sessions WHERE id = s_user));

  again := public.record_paypal_gift(s_user, 'PR-ORDER-1', 'PR-CAP-1', 10275, 'EUR');
  PERFORM pg_temp.check_that('repeat: same gift, not created again',
    again ->> 'donation_id' = r ->> 'donation_id' AND NOT (again ->> 'created')::boolean);
  PERFORM pg_temp.check_that('repeat: one gift and one consent',
    (SELECT count(*) FROM public.fiat_donations WHERE transaction_id = 'PR-CAP-1') = 1
    AND (SELECT count(*) FROM public.donation_consents WHERE donation_ref = 'PR-CAP-1') = 1);

  PERFORM public.record_paypal_gift(s_guest, 'PR-ORDER-2', 'PR-CAP-2', 3000, 'JPY', 'venmo');
  SELECT * INTO c FROM public.donation_consents WHERE donation_ref = 'PR-CAP-2';
  PERFORM pg_temp.check_that('guest: consent is tied to the email',
    c.user_id IS NULL AND c.donor_email = 'pr-guest@example.invalid');
  PERFORM pg_temp.check_that('guest: yen are stored whole, with no settlement yet',
    (SELECT amount_cents = 3000 AND settled_gross_minor IS NULL AND payment_method = 'paypal'
     FROM public.fiat_donations WHERE transaction_id = 'PR-CAP-2'));

  -- ----------------------------------------------------------------- refusals
  PERFORM pg_temp.check_raises('refuse: wrong amount', format(v_call, s_bare, 'PR-ORDER-3', 999, 'USD'), 'does not match');
  PERFORM pg_temp.check_raises('refuse: wrong currency', format(v_call, s_bare, 'PR-ORDER-3', 1000, 'EUR'), 'does not match');
  PERFORM pg_temp.check_raises('refuse: wrong order', format(v_call, s_bare, 'PR-ORDER-1', 1000, 'USD'), 'does not belong');
  PERFORM pg_temp.check_raises('refuse: no consent', format(v_call, s_bare, 'PR-ORDER-3', 1000, 'USD'), 'no recorded consent');
  PERFORM pg_temp.check_that('refuse: nothing is left behind',
    NOT EXISTS (SELECT 1 FROM public.fiat_donations WHERE transaction_id = 'PR-CAP-X')
    AND (SELECT state = 'created' FROM public.checkout_sessions WHERE id = s_bare));

  -- ------------------------------------------------------------------ limits
  SELECT array_agg(public.hit_payment_rate_limit('pr:one', 2, 600) ORDER BY n) INTO v_waits
  FROM generate_series(1, 3) n;
  PERFORM pg_temp.check_that('limit: two allowed, the third waits',
    v_waits[1] = 0 AND v_waits[2] = 0 AND v_waits[3] BETWEEN 1 AND 600, v_waits::text);
  PERFORM pg_temp.check_that('limit: keys are separate',
    public.hit_payment_rate_limit('pr:two', 2, 600) = 0);

  -- ------------------------------------------------------------------- purge
  INSERT INTO public.checkout_handoffs (token_hash, platform, giving_type, created_at)
  VALUES ('pr-old', 'ios', 'direct', now() - interval '8 days') RETURNING id INTO h_old;
  UPDATE public.checkout_sessions SET handoff_id = h_old WHERE id = s_bare;
  UPDATE public.payment_rate_limits SET window_start = now() - interval '2 days' WHERE key = 'pr:one';
  UPDATE public.checkout_sessions SET created_at = now() - interval '8 days' WHERE id = s_user;
  PERFORM public.purge_stale_checkout_data();
  PERFORM pg_temp.check_that('purge: old counters go, recent ones stay',
    NOT EXISTS (SELECT 1 FROM public.payment_rate_limits WHERE key = 'pr:one')
    AND EXISTS (SELECT 1 FROM public.payment_rate_limits WHERE key = 'pr:two'));
  PERFORM pg_temp.check_that('purge: an old link goes, its session stays',
    (SELECT handoff_id IS NULL FROM public.checkout_sessions WHERE id = s_bare));
  PERFORM pg_temp.check_that('purge: a recorded session loses its donor details',
    (SELECT donor_id IS NULL AND donor_email IS NULL AND donor_address IS NULL
     FROM public.checkout_sessions WHERE id = s_user));

  -- ------------------------------------------------------------------ access
  PERFORM pg_temp.check_that('access: only the service role may call the functions',
    NOT has_function_privilege('authenticated', 'public.record_paypal_gift(uuid,text,text,bigint,text,text,text,text,jsonb,text,text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.hit_payment_rate_limit(text,integer,integer)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.purge_stale_checkout_data()', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.hit_payment_rate_limit(text,integer,integer)', 'EXECUTE'));
  PERFORM pg_temp.check_that('access: browsers cannot read the counters',
    NOT has_table_privilege('anon', 'public.payment_rate_limits', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.payment_rate_limits', 'SELECT'));
END;
$t$;

SELECT result, test FROM _pr_results ORDER BY result DESC, test;

ROLLBACK;
