-- =============================================================================
-- PayPal migration, PR 4.1 (D): monthly gifts, saving and first payment
--
-- PayPal keeps the card or PayPal account in its vault; we keep only the token.
-- record_paypal_monthly_gift writes the first gift and the monthly gift in one
-- transaction. The scheduler for later months comes with PR 4.2.
--
-- fiat_subscriptions was named by an old migration but never existed in the
-- live database. Where a leftover does exist, this migration stops with an
-- error instead of guessing.
-- =============================================================================

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS monthly_terms JSONB;

COMMENT ON COLUMN public.checkout_sessions.monthly_terms IS
  'Agreement to be charged every month: version, locale, agreedAt. NULL for one-time gifts.';

CREATE TABLE public.fiat_subscriptions (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_session_id UUID        NOT NULL UNIQUE REFERENCES public.checkout_sessions(id),
  donor_id            UUID,
  donor_email         TEXT        NOT NULL,
  donor_name          TEXT        NOT NULL,
  donor_address       TEXT,
  locale              TEXT        NOT NULL,
  giving_type         TEXT        NOT NULL
    CONSTRAINT fiat_subscriptions_giving_type_check CHECK (giving_type IN ('direct', 'cef', 'cif')),
  charity_id          UUID,
  cause_id            UUID,
  fund_id             UUID,
  gift_minor          BIGINT      NOT NULL
    CONSTRAINT fiat_subscriptions_gift_check CHECK (gift_minor > 0),
  fee_cover_minor     BIGINT      NOT NULL DEFAULT 0
    CONSTRAINT fiat_subscriptions_fee_check CHECK (fee_cover_minor >= 0),
  total_minor         BIGINT      NOT NULL,
  currency            TEXT        NOT NULL,
  cover_fees          BOOLEAN     NOT NULL DEFAULT false,
  processor           TEXT        NOT NULL DEFAULT 'paypal'
    CONSTRAINT fiat_subscriptions_processor_check CHECK (processor = 'paypal'),
  payment_method      TEXT        NOT NULL
    CONSTRAINT fiat_subscriptions_method_check CHECK (payment_method IN ('card', 'paypal')),
  card_type           TEXT,
  card_last_four      TEXT,
  vault_id            TEXT,
  vault_customer_id   TEXT,
  consent_id          UUID        NOT NULL REFERENCES public.donation_consents(id),
  terms_version       TEXT        NOT NULL,
  terms_locale        TEXT        NOT NULL,
  terms_agreed_at     TIMESTAMPTZ NOT NULL,
  status              TEXT        NOT NULL
    CONSTRAINT fiat_subscriptions_status_check
      CHECK (status IN ('awaiting_token', 'active', 'paused', 'cancelled')),
  status_reason       TEXT,
  anchor_day          SMALLINT    NOT NULL
    CONSTRAINT fiat_subscriptions_anchor_check CHECK (anchor_day BETWEEN 1 AND 31),
  next_charge_at      TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fiat_subscriptions_total_check CHECK (total_minor = gift_minor + fee_cover_minor),
  CONSTRAINT fiat_subscriptions_token_check CHECK (status <> 'active' OR vault_id IS NOT NULL)
);

CREATE INDEX idx_fiat_subscriptions_donor ON public.fiat_subscriptions (donor_id)
  WHERE donor_id IS NOT NULL;
CREATE INDEX idx_fiat_subscriptions_due ON public.fiat_subscriptions (next_charge_at)
  WHERE status = 'active';
CREATE INDEX idx_fiat_subscriptions_vault ON public.fiat_subscriptions (vault_id)
  WHERE vault_id IS NOT NULL;
CREATE INDEX idx_fiat_subscriptions_consent ON public.fiat_subscriptions (consent_id);

COMMENT ON COLUMN public.fiat_subscriptions.status IS
  'awaiting_token: first payment taken, PayPal has not sent the saved payment method yet.';
COMMENT ON COLUMN public.fiat_subscriptions.vault_id IS
  'PayPal payment token. Charges the donor, so no client role can read it.';
COMMENT ON COLUMN public.fiat_subscriptions.anchor_day IS
  'Day of the month (UTC) of the first payment. Shorter months use their last day.';

-- One row per monthly gift and month: the unique key stops a second charge.
CREATE TABLE public.fiat_subscription_charges (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID        NOT NULL REFERENCES public.fiat_subscriptions(id),
  period          TEXT        NOT NULL
    CONSTRAINT fiat_subscription_charges_period_check CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  state           TEXT        NOT NULL
    CONSTRAINT fiat_subscription_charges_state_check
      CHECK (state IN ('claimed', 'pending', 'recorded', 'failed')),
  attempts        INTEGER     NOT NULL DEFAULT 1,
  order_id        TEXT,
  capture_id      TEXT,
  donation_id     UUID        REFERENCES public.fiat_donations(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (subscription_id, period)
);

CREATE INDEX idx_fiat_subscription_charges_donation
  ON public.fiat_subscription_charges (donation_id)
  WHERE donation_id IS NOT NULL;

ALTER TABLE public.fiat_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fiat_subscription_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fiat_subscriptions, public.fiat_subscription_charges FROM anon, authenticated;
GRANT ALL ON public.fiat_subscriptions, public.fiat_subscription_charges TO service_role;

-- Signed-in donors see their own monthly gifts, without the token.
GRANT SELECT (
  id, donor_id, giving_type, charity_id, cause_id, fund_id, gift_minor, fee_cover_minor,
  total_minor, currency, cover_fees, payment_method, card_type, card_last_four,
  status, status_reason, next_charge_at, created_at
) ON public.fiat_subscriptions TO authenticated;

CREATE POLICY "Donors can read own monthly gifts"
  ON public.fiat_subscriptions
  FOR SELECT TO authenticated
  USING (donor_id IN (
    SELECT p.id FROM public.profiles p WHERE p.user_id = (SELECT auth.uid())
  ));

-- -----------------------------------------------------------------------------
-- Records the first payment and starts the monthly gift
--
-- Same arguments as record_paypal_gift, plus the saved payment method:
-- p_vault holds id and customer_id, both missing when PayPal has not sent them.
-- Calling it again changes nothing, except that a token that was missing is
-- added.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.record_paypal_monthly_gift(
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
  p_fund_name      TEXT DEFAULT NULL,
  p_vault          JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift         JSONB;
  v_session      public.checkout_sessions%ROWTYPE;
  v_consent      UUID;
  v_subscription public.fiat_subscriptions%ROWTYPE;
  v_vault_id     TEXT := NULLIF(p_vault ->> 'id', '');
  v_now          TIMESTAMP := now() AT TIME ZONE 'UTC';
BEGIN
  -- Checks the order and the amount, and locks the session.
  v_gift := public.record_paypal_gift(
    p_session_id, p_order_id, p_capture_id, p_amount_minor, p_currency,
    p_funding_source, p_card_brand, p_card_last_four, p_settlement,
    p_cause_name, p_fund_name
  );

  SELECT * INTO STRICT v_session
  FROM public.checkout_sessions cs
  WHERE cs.id = p_session_id;
  IF v_session.monthly_terms IS NULL THEN
    RAISE EXCEPTION 'Checkout session is not for a monthly gift';
  END IF;

  SELECT dc.id INTO v_consent
  FROM public.donation_consents dc
  WHERE dc.donation_type = 'fiat' AND dc.donation_ref = p_capture_id
  ORDER BY dc.consented_at
  LIMIT 1;

  INSERT INTO public.fiat_subscriptions (
    checkout_session_id, donor_id, donor_email, donor_name, donor_address, locale,
    giving_type, charity_id, cause_id, fund_id,
    gift_minor, fee_cover_minor, total_minor, currency, cover_fees,
    payment_method, card_type, card_last_four, vault_id, vault_customer_id,
    consent_id, terms_version, terms_locale, terms_agreed_at,
    status, anchor_day, next_charge_at
  ) VALUES (
    v_session.id, v_session.donor_id, v_session.donor_email, v_session.donor_name,
    v_session.donor_address #>> '{}', v_session.consent_locale,
    v_session.giving_type, v_session.charity_id, v_session.cause_id, v_session.fund_id,
    v_session.gift_minor, COALESCE(v_session.fee_cover_minor, 0), v_session.total_minor,
    upper(v_session.currency), COALESCE(v_session.cover_fees, false),
    CASE WHEN p_funding_source = 'paypal' THEN 'paypal' ELSE 'card' END,
    p_card_brand, p_card_last_four, v_vault_id, NULLIF(p_vault ->> 'customer_id', ''),
    v_consent, v_session.monthly_terms ->> 'version', v_session.monthly_terms ->> 'locale',
    (v_session.monthly_terms ->> 'agreedAt')::TIMESTAMPTZ,
    CASE WHEN v_vault_id IS NULL THEN 'awaiting_token' ELSE 'active' END,
    extract(day FROM v_now)::SMALLINT,
    (v_now + INTERVAL '1 month') AT TIME ZONE 'UTC'
  )
  ON CONFLICT (checkout_session_id) DO NOTHING;

  IF v_vault_id IS NOT NULL THEN
    PERFORM public.attach_paypal_vault_token(p_order_id, v_vault_id, p_vault ->> 'customer_id');
  END IF;

  SELECT * INTO STRICT v_subscription
  FROM public.fiat_subscriptions fs
  WHERE fs.checkout_session_id = p_session_id;

  INSERT INTO public.fiat_subscription_charges (
    subscription_id, period, state, order_id, capture_id, donation_id
  ) VALUES (
    -- The month it started, also when this call is repeated in a later month.
    v_subscription.id, to_char(v_subscription.created_at AT TIME ZONE 'UTC', 'YYYY-MM'),
    'recorded', p_order_id, p_capture_id, (v_gift ->> 'donation_id')::UUID
  )
  ON CONFLICT (subscription_id, period) DO NOTHING;

  RETURN v_gift || jsonb_build_object(
    'monthly_status', v_subscription.status,
    'next_charge_at', v_subscription.next_charge_at
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- Adds the saved payment method to a monthly gift that waits for it
--
-- PayPal names the order in the event, or else only its own customer id, which
-- is new for every checkout. Returns false when no monthly gift matches.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.attach_paypal_vault_token(
  p_order_id    TEXT,
  p_vault_id    TEXT,
  p_customer_id TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(p_vault_id, '') = '' THEN
    RAISE EXCEPTION 'Vault id is required';
  END IF;

  UPDATE public.fiat_subscriptions fs
  SET vault_id = COALESCE(fs.vault_id, p_vault_id),
      vault_customer_id = COALESCE(fs.vault_customer_id, NULLIF(p_customer_id, '')),
      status = CASE WHEN fs.status = 'awaiting_token' THEN 'active' ELSE fs.status END,
      updated_at = now()
  WHERE EXISTS (
      SELECT 1 FROM public.checkout_sessions cs
      WHERE cs.id = fs.checkout_session_id AND cs.paypal_order_id = p_order_id
    )
    OR (p_order_id IS NULL AND fs.vault_customer_id = p_customer_id);
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.record_paypal_monthly_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_paypal_monthly_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB)
  TO service_role;
REVOKE ALL ON FUNCTION public.attach_paypal_vault_token(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_paypal_vault_token(TEXT, TEXT, TEXT) TO service_role;
