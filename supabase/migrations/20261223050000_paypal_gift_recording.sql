-- =============================================================================
-- PayPal migration, PR 1.2 (A): recording a gift, and limits on payment attempts
--
-- record_paypal_gift writes the gift, the consent and the session state in one
-- transaction, so none of them can exist without the others. The browser and
-- the coming webhook both call it; whichever is second finds the same gift.
-- =============================================================================

ALTER TABLE public.checkout_handoffs
  -- Set when the link is redeemed: a short-lived token for this one gift.
  ADD COLUMN IF NOT EXISTS checkout_token_hash TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS checkout_expires_at TIMESTAMPTZ;

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS capture_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS handoff_id UUID
    REFERENCES public.checkout_handoffs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_handoff
  ON public.checkout_sessions (handoff_id)
  WHERE handoff_id IS NOT NULL;

COMMENT ON COLUMN public.checkout_sessions.donor_address IS
  'Connected wallet address of the donor, as a JSON string. Not a postal address.';

CREATE OR REPLACE FUNCTION public.record_paypal_gift(
  p_session_id     UUID,
  p_order_id       TEXT,
  p_capture_id     TEXT,
  p_amount_minor   BIGINT,
  p_currency       TEXT,
  p_funding_source TEXT DEFAULT NULL,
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
  v_session  public.checkout_sessions%ROWTYPE;
  v_donation UUID;
  v_user     UUID;
  v_created  BOOLEAN := true;
BEGIN
  SELECT * INTO v_session
  FROM public.checkout_sessions cs
  WHERE cs.id = p_session_id AND cs.provider = 'paypal'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Checkout session not found';
  END IF;
  IF COALESCE(p_capture_id, '') = '' THEN
    RAISE EXCEPTION 'Capture id is required';
  END IF;
  IF v_session.paypal_order_id IS DISTINCT FROM p_order_id THEN
    RAISE EXCEPTION 'Order does not belong to this checkout session';
  END IF;
  IF v_session.total_minor IS DISTINCT FROM p_amount_minor
     OR upper(v_session.currency) IS DISTINCT FROM upper(p_currency) THEN
    RAISE EXCEPTION 'Captured amount does not match the checkout session';
  END IF;

  INSERT INTO public.fiat_donations (
    donor_id, donor_email, donor_name, donor_address, charity_id, cause_id, fund_id,
    cause_name, fund_name, amount_cents, currency, fee_covered,
    payment_method, card_type, card_last_four, processor, transaction_id,
    processor_order_id, checkout_session_id, funding_source,
    settlement_currency, settled_gross_minor, processor_fee_minor, net_minor, exchange_rate,
    status, disbursement_status
  ) VALUES (
    v_session.donor_id, v_session.donor_email, v_session.donor_name,
    v_session.donor_address #>> '{}',
    v_session.charity_id, v_session.cause_id, v_session.fund_id,
    p_cause_name, p_fund_name, p_amount_minor, upper(p_currency),
    COALESCE(v_session.cover_fees, false),
    CASE WHEN p_funding_source IN ('paypal', 'venmo') THEN 'paypal' ELSE 'card' END,
    p_card_brand, p_card_last_four, 'paypal', p_capture_id,
    p_order_id, v_session.id, p_funding_source,
    p_settlement ->> 'settlement_currency',
    (p_settlement ->> 'settled_gross_minor')::BIGINT,
    (p_settlement ->> 'processor_fee_minor')::BIGINT,
    (p_settlement ->> 'net_minor')::BIGINT,
    (p_settlement ->> 'exchange_rate')::NUMERIC,
    'completed', 'pending'
  )
  ON CONFLICT (processor, transaction_id)
    WHERE transaction_id IS NOT NULL AND transaction_id <> ''
    DO NOTHING
  RETURNING id INTO v_donation;

  IF v_donation IS NULL THEN
    v_created := false;
    SELECT fd.id INTO STRICT v_donation
    FROM public.fiat_donations fd
    WHERE fd.processor = 'paypal' AND fd.transaction_id = p_capture_id;
  ELSE
    IF v_session.consent_version IS NULL OR v_session.consent_locale IS NULL THEN
      RAISE EXCEPTION 'Checkout session has no recorded consent';
    END IF;

    SELECT p.user_id INTO v_user FROM public.profiles p WHERE p.id = v_session.donor_id;

    INSERT INTO public.donation_consents (
      user_id, donor_email, charity_id, donation_type, donation_ref,
      consent_text_version, locale, consented_at
    ) VALUES (
      v_user, CASE WHEN v_user IS NULL THEN v_session.donor_email END,
      v_session.charity_id, 'fiat', p_capture_id,
      v_session.consent_version, v_session.consent_locale,
      COALESCE(v_session.consented_at, now())
    );
  END IF;

  UPDATE public.checkout_sessions cs
  SET state = 'recorded', validated = true
  WHERE cs.id = v_session.id;

  RETURN jsonb_build_object('donation_id', v_donation, 'created', v_created);
END;
$$;

REVOKE ALL ON FUNCTION public.record_paypal_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_paypal_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT)
  TO service_role;

-- -----------------------------------------------------------------------------
-- Payment attempt limits, shared by every function instance
--
-- The key is a keyed hash of the caller's IP address, never the address itself.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_rate_limits (
  key          TEXT        NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  hits         INTEGER     NOT NULL DEFAULT 1,
  PRIMARY KEY (key, window_start)
);

ALTER TABLE public.payment_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_rate_limits FROM anon, authenticated;
GRANT ALL ON public.payment_rate_limits TO service_role;

-- Counts one attempt. Returns 0 when allowed, else the seconds to wait.
CREATE OR REPLACE FUNCTION public.hit_payment_rate_limit(
  p_key            TEXT,
  p_max            INTEGER,
  p_window_seconds INTEGER
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_start TIMESTAMPTZ :=
    to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);
  v_hits  INTEGER;
BEGIN
  INSERT INTO public.payment_rate_limits AS prl (key, window_start)
  VALUES (p_key, v_start)
  ON CONFLICT (key, window_start) DO UPDATE SET hits = prl.hits + 1
  RETURNING prl.hits INTO v_hits;

  IF v_hits <= p_max THEN
    RETURN 0;
  END IF;
  RETURN GREATEST(1, ceil(extract(epoch FROM
    v_start + make_interval(secs => p_window_seconds) - now()))::INTEGER);
END;
$$;

REVOKE ALL ON FUNCTION public.hit_payment_rate_limit(TEXT, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_payment_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;

-- The daily purge (20261223040100) also clears old counters.
CREATE OR REPLACE FUNCTION public.purge_stale_checkout_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cutoff   TIMESTAMPTZ := now() - INTERVAL '7 days';
  v_sessions INTEGER;
  v_cleared  INTEGER;
  v_handoffs INTEGER;
  v_limits   INTEGER;
BEGIN
  DELETE FROM public.checkout_sessions cs
  WHERE cs.created_at < v_cutoff
    AND cs.state IN ('created', 'approved', 'failed')
    AND cs.validated = false;
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  UPDATE public.checkout_sessions cs
  SET donor_id = NULL, donor_email = NULL, donor_name = NULL, donor_address = NULL
  WHERE cs.created_at < v_cutoff
    AND cs.state = 'recorded'
    AND (cs.donor_id IS NOT NULL OR cs.donor_email IS NOT NULL
         OR cs.donor_name IS NOT NULL OR cs.donor_address IS NOT NULL);
  GET DIAGNOSTICS v_cleared = ROW_COUNT;

  DELETE FROM public.checkout_handoffs ch WHERE ch.created_at < v_cutoff;
  GET DIAGNOSTICS v_handoffs = ROW_COUNT;

  DELETE FROM public.payment_rate_limits prl
  WHERE prl.window_start < now() - INTERVAL '1 day';
  GET DIAGNOSTICS v_limits = ROW_COUNT;

  RETURN jsonb_build_object('sessions_deleted', v_sessions,
    'sessions_cleared', v_cleared, 'handoffs_deleted', v_handoffs,
    'rate_limits_deleted', v_limits);
END;
$$;
