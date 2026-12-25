-- =============================================================================
-- PayPal migration, PR 4.2 (A): charging monthly gifts after the first month
--
-- Every hour the function paypal-bill-subscriptions claims what is due here and
-- charges it at PayPal. It does nothing until PAYPAL_MONTHLY_ENABLED is set.
--
--   claimed   being charged; claimed again when the function never answered
--   pending   PayPal accepted the payment and has not finished it
--   recorded  the gift is in fiat_donations
--   failed    refused; next_attempt_at is set while another attempt is planned
-- =============================================================================

ALTER TABLE public.fiat_subscriptions
  ADD COLUMN cancelled_at TIMESTAMPTZ;

ALTER TABLE public.fiat_subscription_charges
  ADD COLUMN claimed_until   TIMESTAMPTZ,
  ADD COLUMN first_failed_at TIMESTAMPTZ,
  ADD COLUMN next_attempt_at TIMESTAMPTZ,
  ADD COLUMN last_error      TEXT;

COMMENT ON COLUMN public.fiat_subscription_charges.claimed_until IS
  'Until then one run of the function owns this charge. Afterwards the next run checks it at PayPal.';
COMMENT ON COLUMN public.fiat_subscription_charges.attempts IS
  'Number of the current attempt, 1 to 3. A repeat after a lost answer is not a new attempt.';

CREATE INDEX idx_fiat_subscription_charges_retry
  ON public.fiat_subscription_charges (next_attempt_at)
  WHERE state = 'failed' AND next_attempt_at IS NOT NULL;
CREATE INDEX idx_fiat_subscription_charges_open
  ON public.fiat_subscription_charges (claimed_until)
  WHERE state IN ('claimed', 'pending');

-- Saved payment methods to delete at PayPal. Holds no link to the donor, so it
-- can outlive an erased account until PayPal has confirmed the deletion.
CREATE TABLE public.paypal_vault_deletions (
  vault_id        TEXT        PRIMARY KEY,
  attempts        INTEGER     NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.paypal_vault_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paypal_vault_deletions FROM anon, authenticated;
GRANT ALL ON public.paypal_vault_deletions TO service_role;

-- -----------------------------------------------------------------------------
-- First payment date after p_after, counted in whole months from p_from and
-- always on the anchor day, or on the last day of a shorter month (UTC)
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.next_monthly_charge(
  p_from       TIMESTAMPTZ,
  p_anchor_day INTEGER,
  p_after      TIMESTAMPTZ
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_from  TIMESTAMP := p_from AT TIME ZONE 'UTC';
  v_month TIMESTAMP := date_trunc('month', v_from);
  v_time  INTERVAL := v_from - date_trunc('day', v_from);
  v_next  TIMESTAMPTZ;
BEGIN
  LOOP
    v_month := v_month + INTERVAL '1 month';
    v_next := (
      v_month + v_time + make_interval(days => LEAST(
        p_anchor_day,
        extract(day FROM v_month + INTERVAL '1 month' - INTERVAL '1 day')::INTEGER
      ) - 1)
    ) AT TIME ZONE 'UTC';
    EXIT WHEN v_next > p_after;
  END LOOP;
  RETURN v_next;
END;
$$;

-- -----------------------------------------------------------------------------
-- Claims the charges to work on now
--
-- Two runs at once never get the same charge: rows are locked, and the unique
-- key allows one charge per monthly gift and month. A month that is more than a
-- week late is skipped, so that nobody is charged on an unexpected day or twice
-- in a row after the function was switched off.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.claim_monthly_charges(p_limit INTEGER DEFAULT 20)
RETURNS SETOF public.fiat_subscription_charges
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lease        TIMESTAMPTZ := now() + INTERVAL '15 minutes';
  v_subscription public.fiat_subscriptions%ROWTYPE;
  v_charge       public.fiat_subscription_charges%ROWTYPE;
  v_left         INTEGER := p_limit;
BEGIN
  -- Unfinished work first: the donor may already have paid. A cancelled gift
  -- is included, because its last payment still has to be looked up.
  FOR v_charge IN
    UPDATE public.fiat_subscription_charges fc
    SET claimed_until = v_lease, updated_at = now()
    WHERE fc.id = ANY (ARRAY(
      SELECT open_charge.id
      FROM public.fiat_subscription_charges open_charge
      WHERE open_charge.state IN ('claimed', 'pending')
        AND open_charge.claimed_until < now()
      ORDER BY open_charge.claimed_until
      LIMIT v_left
      FOR UPDATE SKIP LOCKED
    ))
    RETURNING fc.*
  LOOP
    v_left := v_left - 1;
    RETURN NEXT v_charge;
  END LOOP;

  -- Refused charges whose next attempt is due.
  FOR v_charge IN
    UPDATE public.fiat_subscription_charges fc
    SET state = 'claimed', attempts = fc.attempts + 1, order_id = NULL,
        capture_id = NULL, next_attempt_at = NULL, claimed_until = v_lease,
        updated_at = now()
    WHERE fc.id = ANY (ARRAY(
      SELECT refused.id
      FROM public.fiat_subscription_charges refused
      JOIN public.fiat_subscriptions fs ON fs.id = refused.subscription_id
      WHERE refused.state = 'failed'
        AND refused.next_attempt_at <= now()
        AND fs.status = 'active'
      ORDER BY refused.next_attempt_at
      LIMIT v_left
      FOR UPDATE OF refused SKIP LOCKED
    ))
    RETURNING fc.*
  LOOP
    v_left := v_left - 1;
    RETURN NEXT v_charge;
  END LOOP;

  FOR v_subscription IN
    SELECT * FROM public.fiat_subscriptions fs
    WHERE fs.status = 'active' AND fs.next_charge_at <= now()
    ORDER BY fs.next_charge_at
    LIMIT v_left
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.fiat_subscriptions fs
    SET next_charge_at = public.next_monthly_charge(
          v_subscription.next_charge_at, v_subscription.anchor_day, now()),
        updated_at = now()
    WHERE fs.id = v_subscription.id;

    CONTINUE WHEN v_subscription.next_charge_at < now() - INTERVAL '7 days';

    INSERT INTO public.fiat_subscription_charges (
      subscription_id, period, state, claimed_until
    ) VALUES (
      v_subscription.id,
      to_char(v_subscription.next_charge_at AT TIME ZONE 'UTC', 'YYYY-MM'),
      'claimed', v_lease
    )
    ON CONFLICT (subscription_id, period) DO NOTHING
    RETURNING * INTO v_charge;
    IF FOUND THEN
      RETURN NEXT v_charge;
    END IF;
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- The last step before money moves: stores the order and returns the payment
-- method to charge. Returns NULL when the monthly gift is no longer active.
--
-- cancel_monthly_gift locks the same row, so one of the two comes first: either
-- the gift is cancelled and never charged, or the payment has started and the
-- donor is told so (a claimed charge with an order_id).
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.start_monthly_capture(
  p_charge_id     UUID,
  p_claimed_until TIMESTAMPTZ,
  p_order_id      TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_subscription UUID;
  v_vault_id     TEXT;
BEGIN
  -- Matching claimed_until proves that no other run took the charge over.
  SELECT fc.subscription_id INTO v_subscription
  FROM public.fiat_subscription_charges fc
  WHERE fc.id = p_charge_id
    AND fc.state IN ('claimed', 'pending')
    AND fc.claimed_until = p_claimed_until
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Monthly charge % was taken over', p_charge_id;
  END IF;

  SELECT fs.vault_id INTO v_vault_id
  FROM public.fiat_subscriptions fs
  WHERE fs.id = v_subscription AND fs.status = 'active' AND fs.vault_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  UPDATE public.fiat_subscription_charges fc
  SET order_id = p_order_id, updated_at = now()
  WHERE fc.id = p_charge_id;
  RETURN v_vault_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- Records a paid monthly charge as a gift. Calling it again changes nothing.
-- The donor's original consent stays linked through the monthly gift.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.record_paypal_monthly_charge(
  p_charge_id      UUID,
  p_order_id       TEXT,
  p_capture_id     TEXT,
  p_amount_minor   BIGINT,
  p_currency       TEXT,
  p_card_brand     TEXT DEFAULT NULL,
  p_card_last_four TEXT DEFAULT NULL,
  p_settlement     JSONB DEFAULT '{}'::jsonb,
  p_cause_name     TEXT DEFAULT NULL,
  p_fund_name      TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_charge       public.fiat_subscription_charges%ROWTYPE;
  v_subscription public.fiat_subscriptions%ROWTYPE;
  v_donation     UUID;
BEGIN
  IF COALESCE(p_capture_id, '') = '' THEN
    RAISE EXCEPTION 'Capture id is required';
  END IF;
  SELECT * INTO v_charge
  FROM public.fiat_subscription_charges fc
  WHERE fc.id = p_charge_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Monthly charge not found';
  END IF;
  IF v_charge.state = 'recorded' THEN
    IF v_charge.capture_id IS DISTINCT FROM p_capture_id THEN
      RAISE EXCEPTION 'Monthly charge % was already paid by another payment', p_charge_id;
    END IF;
    RETURN jsonb_build_object('donation_id', v_charge.donation_id, 'created', false);
  END IF;

  SELECT * INTO STRICT v_subscription
  FROM public.fiat_subscriptions fs
  WHERE fs.id = v_charge.subscription_id;
  IF v_subscription.total_minor <> p_amount_minor
     OR v_subscription.currency <> upper(p_currency) THEN
    RAISE EXCEPTION 'Captured amount does not match the monthly gift';
  END IF;

  INSERT INTO public.fiat_donations (
    donor_id, donor_email, donor_name, donor_address, charity_id, cause_id, fund_id,
    cause_name, fund_name, amount_cents, currency, fee_covered,
    payment_method, card_type, card_last_four, processor, transaction_id,
    processor_order_id, subscription_id, funding_source,
    settlement_currency, settled_gross_minor, processor_fee_minor, net_minor, exchange_rate,
    status, disbursement_status
  ) VALUES (
    v_subscription.donor_id, v_subscription.donor_email, v_subscription.donor_name,
    v_subscription.donor_address,
    v_subscription.charity_id, v_subscription.cause_id, v_subscription.fund_id,
    p_cause_name, p_fund_name, p_amount_minor, upper(p_currency),
    v_subscription.cover_fees, v_subscription.payment_method,
    COALESCE(p_card_brand, v_subscription.card_type),
    COALESCE(p_card_last_four, v_subscription.card_last_four),
    'paypal', p_capture_id, p_order_id, v_subscription.id, v_subscription.payment_method,
    p_settlement ->> 'settlement_currency',
    (p_settlement ->> 'settled_gross_minor')::BIGINT,
    (p_settlement ->> 'processor_fee_minor')::BIGINT,
    (p_settlement ->> 'net_minor')::BIGINT,
    (p_settlement ->> 'exchange_rate')::NUMERIC,
    'completed', 'pending'
  )
  RETURNING id INTO v_donation;

  UPDATE public.fiat_subscription_charges fc
  SET state = 'recorded', order_id = p_order_id, capture_id = p_capture_id,
      donation_id = v_donation, claimed_until = NULL, next_attempt_at = NULL,
      last_error = NULL, updated_at = now()
  WHERE fc.id = p_charge_id;

  RETURN jsonb_build_object('donation_id', v_donation, 'created', true);
END;
$$;

-- -----------------------------------------------------------------------------
-- Records a refused monthly charge
--
-- Next attempts are 3 and 7 days after the first refusal. After the third
-- refusal, or at once when p_pause_reason is given, the monthly gift is paused.
-- p_order_id must be the order of the current attempt, so a late message about
-- an earlier attempt changes nothing.
-- Returns outcome: retry, paused, or ignored when there is nothing to tell the
-- donor.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.fail_paypal_monthly_charge(
  p_charge_id    UUID,
  p_order_id     TEXT,
  p_error        TEXT,
  p_pause_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_charge   public.fiat_subscription_charges%ROWTYPE;
  v_active   BOOLEAN;
  v_first    TIMESTAMPTZ;
  v_next     TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_charge
  FROM public.fiat_subscription_charges fc
  WHERE fc.id = p_charge_id
  FOR UPDATE;
  IF NOT FOUND OR v_charge.state NOT IN ('claimed', 'pending')
     OR v_charge.order_id IS DISTINCT FROM p_order_id THEN
    RETURN jsonb_build_object('outcome', 'ignored');
  END IF;

  SELECT fs.status = 'active' INTO STRICT v_active
  FROM public.fiat_subscriptions fs
  WHERE fs.id = v_charge.subscription_id;

  v_first := COALESCE(v_charge.first_failed_at, now());
  IF v_active AND p_pause_reason IS NULL AND v_charge.attempts < 3 THEN
    v_next := v_first + CASE v_charge.attempts
      WHEN 1 THEN INTERVAL '3 days' ELSE INTERVAL '7 days' END;
  END IF;

  UPDATE public.fiat_subscription_charges fc
  SET state = 'failed', first_failed_at = v_first, next_attempt_at = v_next,
      claimed_until = NULL, last_error = left(p_error, 200), updated_at = now()
  WHERE fc.id = p_charge_id;

  IF NOT v_active THEN
    RETURN jsonb_build_object('outcome', 'ignored');
  END IF;
  IF v_next IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'retry', 'next_attempt_at', v_next);
  END IF;

  UPDATE public.fiat_subscriptions fs
  SET status = 'paused', status_reason = COALESCE(p_pause_reason, 'payment_failed'),
      updated_at = now()
  WHERE fs.id = v_charge.subscription_id AND fs.status = 'active';
  RETURN jsonb_build_object('outcome', CASE WHEN FOUND THEN 'paused' ELSE 'ignored' END);
END;
$$;

-- -----------------------------------------------------------------------------
-- Cancels a monthly gift. Charging stops here, before PayPal is asked to delete
-- the saved payment method, so a failed deletion never charges anyone again.
-- Returns false when it was already cancelled.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.cancel_monthly_gift(p_subscription_id UUID, p_reason TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_vault_id TEXT;
BEGIN
  SELECT fs.vault_id INTO v_vault_id
  FROM public.fiat_subscriptions fs
  WHERE fs.id = p_subscription_id AND fs.status <> 'cancelled'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.fiat_subscriptions fs
  SET status = 'cancelled', status_reason = p_reason, cancelled_at = now(),
      vault_id = NULL, updated_at = now()
  WHERE fs.id = p_subscription_id;

  UPDATE public.fiat_subscription_charges fc
  SET next_attempt_at = NULL, updated_at = now()
  WHERE fc.subscription_id = p_subscription_id AND fc.next_attempt_at IS NOT NULL;

  IF v_vault_id IS NOT NULL THEN
    INSERT INTO public.paypal_vault_deletions (vault_id) VALUES (v_vault_id)
    ON CONFLICT (vault_id) DO NOTHING;
  END IF;
  RETURN true;
END;
$$;

-- -----------------------------------------------------------------------------
-- Starts a paused monthly gift again, from its next normal date. The missed
-- month is not charged. Returns NULL when the gift cannot be resumed, for
-- example because the payment method was removed.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.resume_monthly_gift(p_subscription_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.fiat_subscriptions fs
  SET status = 'active', status_reason = NULL, updated_at = now(),
      next_charge_at = CASE
        WHEN fs.next_charge_at > now() THEN fs.next_charge_at
        ELSE public.next_monthly_charge(fs.next_charge_at, fs.anchor_day, now())
      END
  WHERE fs.id = p_subscription_id
    AND fs.status = 'paused'
    AND fs.status_reason = 'payment_failed'
    AND fs.vault_id IS NOT NULL
  RETURNING fs.next_charge_at;
$$;

-- -----------------------------------------------------------------------------
-- Saved payment methods to delete now. Waits 1, 2, 4 ... up to 24 hours between
-- attempts. The caller deletes the row once PayPal has confirmed.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.claim_vault_deletions(p_limit INTEGER DEFAULT 20)
RETURNS SETOF TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.paypal_vault_deletions pvd
  SET attempts = pvd.attempts + 1,
      next_attempt_at = now() + LEAST(
        INTERVAL '1 hour' * power(2, LEAST(pvd.attempts, 10)), INTERVAL '24 hours')
  WHERE pvd.vault_id = ANY (ARRAY(
    SELECT due.vault_id FROM public.paypal_vault_deletions due
    WHERE due.next_attempt_at <= now()
    ORDER BY due.next_attempt_at
    LIMIT p_limit
    FOR UPDATE SKIP LOCKED
  ))
  RETURNING pvd.vault_id;
$$;

-- A payment method that PayPal sends after the donor cancelled is deleted too.
CREATE OR REPLACE FUNCTION public.attach_paypal_vault_token(
  p_order_id    TEXT,
  p_vault_id    TEXT,
  p_customer_id TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF COALESCE(p_vault_id, '') = '' THEN
    RAISE EXCEPTION 'Vault id is required';
  END IF;

  UPDATE public.fiat_subscriptions fs
  SET vault_id = CASE WHEN fs.status = 'cancelled' THEN NULL
                      ELSE COALESCE(fs.vault_id, p_vault_id) END,
      vault_customer_id = COALESCE(fs.vault_customer_id, NULLIF(p_customer_id, '')),
      status = CASE WHEN fs.status = 'awaiting_token' THEN 'active' ELSE fs.status END,
      updated_at = now()
  WHERE EXISTS (
      SELECT 1 FROM public.checkout_sessions cs
      WHERE cs.id = fs.checkout_session_id AND cs.paypal_order_id = p_order_id
    )
    OR (p_order_id IS NULL AND fs.vault_customer_id = p_customer_id)
  RETURNING fs.status INTO v_status;
  IF v_status = 'cancelled' THEN
    INSERT INTO public.paypal_vault_deletions (vault_id) VALUES (p_vault_id)
    ON CONFLICT (vault_id) DO NOTHING;
  END IF;
  RETURN v_status IS NOT NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- Access: only the edge functions
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_function REGPROCEDURE;
BEGIN
  FOREACH v_function IN ARRAY ARRAY[
    'public.next_monthly_charge(timestamptz, integer, timestamptz)',
    'public.claim_monthly_charges(integer)',
    'public.start_monthly_capture(uuid, timestamptz, text)',
    'public.record_paypal_monthly_charge(uuid, text, text, bigint, text, text, text, jsonb, text, text)',
    'public.fail_paypal_monthly_charge(uuid, text, text, text)',
    'public.cancel_monthly_gift(uuid, text)',
    'public.resume_monthly_gift(uuid)',
    'public.claim_vault_deletions(integer)'
  ]::REGPROCEDURE[] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', v_function);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_function);
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- Hourly run, called like the other scheduled functions: secrets come from the
-- vault, and without them nothing is sent.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.invoke_paypal_bill_subscriptions()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_functions_url TEXT;
  v_cron_secret   TEXT;
BEGIN
  SELECT ds.decrypted_secret INTO v_functions_url
  FROM vault.decrypted_secrets ds WHERE ds.name = 'supabase_functions_url' LIMIT 1;
  SELECT ds.decrypted_secret INTO v_cron_secret
  FROM vault.decrypted_secrets ds WHERE ds.name = 'CRON_SHARED_SECRET' LIMIT 1;
  IF v_functions_url IS NULL OR v_cron_secret IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url     := v_functions_url || '/paypal-bill-subscriptions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_paypal_bill_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_paypal_bill_subscriptions() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'paypal-bill-subscriptions-hourly', '20 * * * *',
      'SELECT public.invoke_paypal_bill_subscriptions()'
    );
  END IF;
END;
$$;
