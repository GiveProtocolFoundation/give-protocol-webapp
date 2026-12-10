-- =============================================================================
-- MVP-OPS-06: admin recording of fiat chargebacks; fiat minimum to USD 5
--
-- Helcim's webhooks carry no dispute or chargeback events (its documented
-- events are cardTransaction and terminalCancel), so a Helcim chargeback is
-- recorded by an admin from the Helcim dashboard notice. These RPCs wrap
-- open_fiat_dispute_hold / resolve_fiat_dispute_hold (20261210010000) so the
-- hold rules stay in one place.
--
-- The card minimum is enforced in the app and the payment edge functions;
-- platform_config.min_donation_usd is updated to match.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Record a chargeback and hold back the PPA 9.5(e) amount
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_record_fiat_dispute(
  p_donation_id          UUID,
  p_amount_cents         INTEGER,
  p_processor_dispute_id TEXT,
  p_dispute_reason       TEXT DEFAULT NULL,
  p_dispute_fee_cents    BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donation RECORD;
  v_existing UUID;
  v_dispute  UUID;
  v_hold     JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  IF p_processor_dispute_id IS NULL OR length(btrim(p_processor_dispute_id)) = 0 THEN
    RAISE EXCEPTION 'processor_dispute_id is required (the chargeback ID from the processor)';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'amount_cents must be positive';
  END IF;

  IF p_dispute_fee_cents IS NULL OR p_dispute_fee_cents < 0 THEN
    RAISE EXCEPTION 'dispute_fee_cents must be zero or positive';
  END IF;

  SELECT id, amount_cents, currency, payment_method
  INTO v_donation
  FROM public.fiat_donations
  WHERE id = p_donation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Donation % not found', p_donation_id;
  END IF;

  IF p_amount_cents > v_donation.amount_cents THEN
    RAISE EXCEPTION 'Disputed amount % exceeds the donation amount %', p_amount_cents, v_donation.amount_cents;
  END IF;

  SELECT id INTO v_existing
  FROM public.fiat_disputes
  WHERE processor_dispute_id = btrim(p_processor_dispute_id);

  IF FOUND THEN
    RETURN jsonb_build_object('dispute_id', v_existing, 'already_recorded', true)
      || public.open_fiat_dispute_hold(v_existing, p_dispute_fee_cents);
  END IF;

  INSERT INTO public.fiat_disputes (
    donation_id, amount_cents, currency, processor, processor_dispute_id,
    dispute_reason, status, processor_response
  )
  VALUES (
    p_donation_id, p_amount_cents, v_donation.currency,
    CASE WHEN v_donation.payment_method = 'paypal' THEN 'paypal' ELSE 'helcim' END,
    btrim(p_processor_dispute_id),
    NULLIF(btrim(p_dispute_reason), ''),
    'open',
    jsonb_build_object('recorded_by', (SELECT auth.uid()), 'source', 'admin', 'dispute_fee_cents', p_dispute_fee_cents)
  )
  RETURNING id INTO v_dispute;

  v_hold := public.open_fiat_dispute_hold(v_dispute, p_dispute_fee_cents);

  RETURN jsonb_build_object('dispute_id', v_dispute, 'already_recorded', false) || v_hold;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_fiat_dispute(UUID, INTEGER, TEXT, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_fiat_dispute(UUID, INTEGER, TEXT, TEXT, BIGINT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Resolve a chargeback (won / lost / settled)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resolve_fiat_dispute(
  p_dispute_id UUID,
  p_status     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donation_id UUID;
  v_current     TEXT;
  v_result      JSONB;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT donation_id, status INTO v_donation_id, v_current
  FROM public.fiat_disputes
  WHERE id = p_dispute_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  IF v_current NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Dispute % is already %', p_dispute_id, v_current;
  END IF;

  v_result := public.resolve_fiat_dispute_hold(p_dispute_id, p_status);

  IF p_status = 'resolved_lost' THEN
    UPDATE public.fiat_donations SET status = 'refunded' WHERE id = v_donation_id;
    -- Attestations are OUT of MVP (spec section 2): nothing to reverse on-chain.
    UPDATE public.fiat_disputes SET attestation_reversal_status = 'skipped' WHERE id = p_dispute_id;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_fiat_dispute(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_fiat_dispute(UUID, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Fiat minimum: USD 5
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_config (key, value, description)
VALUES ('min_donation_usd', '5'::jsonb, 'Minimum accepted card donation in USD (other currencies: about USD 5, see src/config/fiatCurrencies.ts)')
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value,
    description = EXCLUDED.description;
