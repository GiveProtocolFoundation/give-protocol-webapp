-- =============================================================================
-- PayPal migration, PR 1.1: route refunds and disputes by processor
--
-- 1. admin_process_refund and admin_record_fiat_dispute read
--    fiat_donations.processor instead of guessing from payment_method.
-- 2. Recovery holds are always in USD, because grants are. A gift charged in
--    another currency uses its settled USD amount; before this, its hold was
--    written in the gift's currency and never netted.
-- 3. record_processor_dispute / resolve_processor_dispute: service-role entry
--    points for paypal-webhook, on the same hold helpers the admin RPCs use.
-- 4. One dispute row per processor dispute id.
--
-- Partial refunds still mark the whole gift refunded; the webhook PR adds them.
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_fiat_disputes_processor_dispute
  ON public.fiat_disputes (processor, processor_dispute_id);

COMMENT ON COLUMN public.fiat_disputes.net_amount_cents IS
  'Amount held back from the charity in USD cents (PPA 9.5(e)).';

-- -----------------------------------------------------------------------------
-- 1. USD value of part of a gift
-- -----------------------------------------------------------------------------
-- p_amount_minor is in the gift's own currency. Raises when the gift has no USD
-- value yet, so a hold is never silently skipped or booked at the wrong amount.
CREATE OR REPLACE FUNCTION public.fiat_usd_share_cents(
  p_donation_id  UUID,
  p_amount_minor BIGINT
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_charged NUMERIC;
  v_usd     NUMERIC;
BEGIN
  SELECT fd.amount_cents,
         public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)
  INTO v_charged, v_usd
  FROM public.fiat_donations fd
  WHERE fd.id = p_donation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Donation % not found', p_donation_id;
  END IF;

  IF v_usd IS NULL THEN
    RAISE EXCEPTION 'Donation % has no USD settlement amount recorded', p_donation_id;
  END IF;

  IF v_charged = p_amount_minor THEN
    RETURN v_usd::BIGINT;
  END IF;

  RETURN round(p_amount_minor * v_usd / v_charged)::BIGINT;
END;
$$;

REVOKE ALL ON FUNCTION public.fiat_usd_share_cents(UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_usd_share_cents(UUID, BIGINT) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Refunds
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_process_refund(
  p_donation_id   UUID,
  p_category      TEXT,
  p_reason        TEXT,
  p_admin_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donation  RECORD;
  v_existing  RECORD;
  v_granted   BOOLEAN;
  v_refund_id UUID;
BEGIN
  IF p_category IS NULL
     OR p_category NOT IN ('duplicate_charge', 'erroneous_charge', 'unauthorized_charge',
                           'donor_mistake', 'donor_circumstances') THEN
    RETURN jsonb_build_object('success', false, 'error',
      'Refund declined: a donor has no right to a refund on request (PPA 9.7). '
      || 'A refund needs a qualifying category: duplicate_charge, erroneous_charge, '
      || 'unauthorized_charge, donor_mistake, or donor_circumstances.');
  END IF;

  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'A reason is required');
  END IF;

  SELECT id, amount_cents, currency, status, processor, transaction_id, charity_id
  INTO v_donation
  FROM public.fiat_donations
  WHERE id = p_donation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Donation not found');
  END IF;

  IF v_donation.status <> 'completed' THEN
    RETURN jsonb_build_object('success', false, 'error',
      'Only completed donations can be refunded. Current status: ' || v_donation.status);
  END IF;

  SELECT id, status INTO v_existing
  FROM public.fiat_refunds
  WHERE donation_id = p_donation_id
    AND status NOT IN ('failed', 'denied')
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object('success', false, 'error',
      'A refund already exists for this donation (refund_id: ' || v_existing.id
      || ', status: ' || v_existing.status || ')');
  END IF;

  v_granted := public.fiat_donation_is_granted(p_donation_id);

  IF v_granted AND p_category IN ('donor_mistake', 'donor_circumstances') THEN
    RETURN jsonb_build_object('success', false, 'error',
      'Refund declined: the contribution has already been granted. Discretionary refunds '
      || 'are made only before the grant (PPA 9.7); refer the donor to the charity.');
  END IF;

  INSERT INTO public.fiat_refunds (
    donation_id, amount_cents, currency, reason, refund_category,
    status, processor, initiated_by
  )
  VALUES (
    p_donation_id, v_donation.amount_cents, v_donation.currency, p_reason, p_category,
    'approved', v_donation.processor, p_admin_user_id
  )
  RETURNING id INTO v_refund_id;

  RETURN jsonb_build_object(
    'success', true,
    'refund_id', v_refund_id,
    'donation_id', p_donation_id,
    'amount_cents', v_donation.amount_cents,
    'currency', v_donation.currency,
    'processor', v_donation.processor,
    'transaction_id', v_donation.transaction_id,
    'refund_category', p_category,
    'granted', v_granted,
    'recovery_required', v_granted
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_fiat_refund(p_refund_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_refund   RECORD;
  v_donation RECORD;
  v_granted  BOOLEAN;
  v_recovery BIGINT := 0;
  v_hold_id  UUID;
BEGIN
  SELECT id, donation_id, amount_cents, currency, status
  INTO v_refund
  FROM public.fiat_refunds
  WHERE id = p_refund_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund % not found', p_refund_id;
  END IF;

  IF v_refund.status <> 'completed' THEN
    RAISE EXCEPTION 'Refund % is %, not completed', p_refund_id, v_refund.status;
  END IF;

  SELECT id, charity_id INTO v_donation
  FROM public.fiat_donations
  WHERE id = v_refund.donation_id
  FOR UPDATE;

  -- Idempotent: a second call returns the hold created by the first.
  SELECT id, hold_amount_cents INTO v_hold_id, v_recovery
  FROM public.disbursement_holds
  WHERE refund_id = p_refund_id;

  IF FOUND THEN
    RETURN jsonb_build_object('refund_id', p_refund_id, 'granted', true,
      'hold_id', v_hold_id, 'recovery_cents', v_recovery, 'already_finalized', true);
  END IF;

  v_granted := public.fiat_donation_is_granted(v_refund.donation_id);

  UPDATE public.fiat_donations SET status = 'refunded' WHERE id = v_refund.donation_id;

  -- Attestations are OUT of MVP (spec section 2): nothing to reverse on-chain.
  UPDATE public.fiat_refunds
  SET attestation_reversal_status = 'skipped'
  WHERE id = p_refund_id;

  v_recovery := 0;
  v_hold_id := NULL;

  -- Before the grant the refund simply removes the gift from the amount owed:
  -- forwarding already excludes donations with an approved/processing/completed
  -- refund. After the grant the PPA 9.5(e) amount is recovered by netting.
  IF v_granted AND v_donation.charity_id IS NOT NULL THEN
    v_recovery := public.fiat_recovery_amount_cents(
      public.fiat_usd_share_cents(v_refund.donation_id, v_refund.amount_cents), 0);

    IF v_recovery > 0 THEN
      INSERT INTO public.disbursement_holds (
        charity_id, refund_id, hold_amount_cents, currency, status, note
      )
      VALUES (
        v_donation.charity_id, p_refund_id, v_recovery, 'USD', 'active',
        'Post-grant refund recovery under PPA 9.5(e) and 9.6 for donation ' || v_refund.donation_id
      )
      RETURNING id INTO v_hold_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('refund_id', p_refund_id, 'granted', v_granted,
    'hold_id', v_hold_id, 'recovery_cents', v_recovery, 'already_finalized', false);
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Disputes
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.open_fiat_dispute_hold(
  p_dispute_id        UUID,
  p_dispute_fee_cents BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dispute RECORD;
  v_hold_id UUID;
  v_amount  BIGINT;
BEGIN
  SELECT d.id, d.donation_id, d.amount_cents, fd.charity_id
  INTO v_dispute
  FROM public.fiat_disputes d
  JOIN public.fiat_donations fd ON fd.id = d.donation_id
  WHERE d.id = p_dispute_id
  FOR UPDATE OF d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  SELECT id, hold_amount_cents INTO v_hold_id, v_amount
  FROM public.disbursement_holds
  WHERE dispute_id = p_dispute_id;

  IF FOUND THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
      'hold_cents', v_amount, 'already_open', true);
  END IF;

  IF v_dispute.charity_id IS NULL THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', NULL, 'hold_cents', 0);
  END IF;

  v_amount := public.fiat_recovery_amount_cents(
    public.fiat_usd_share_cents(v_dispute.donation_id, v_dispute.amount_cents), p_dispute_fee_cents);

  UPDATE public.fiat_disputes
  SET net_amount_cents = v_amount
  WHERE id = p_dispute_id;

  IF v_amount > 0 THEN
    INSERT INTO public.disbursement_holds (
      charity_id, dispute_id, hold_amount_cents, currency, status, note
    )
    VALUES (
      v_dispute.charity_id, p_dispute_id, v_amount, 'USD', 'active',
      'Dispute hold under PPA 9.5(e) and 9.6'
    )
    RETURNING id INTO v_hold_id;
  END IF;

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
    'hold_cents', v_amount, 'already_open', false);
END;
$$;

-- Shared ending for admin and processor resolutions: settle the hold, and mark
-- the gift refunded when the dispute was lost.
CREATE OR REPLACE FUNCTION public.close_fiat_dispute(
  p_dispute_id UUID,
  p_status     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result JSONB;
BEGIN
  v_result := public.resolve_fiat_dispute_hold(p_dispute_id, p_status);

  IF p_status = 'resolved_lost' THEN
    UPDATE public.fiat_donations fd
    SET status = 'refunded'
    FROM public.fiat_disputes d
    WHERE d.id = p_dispute_id AND fd.id = d.donation_id;

    -- Attestations are OUT of MVP (spec section 2): nothing to reverse on-chain.
    UPDATE public.fiat_disputes
    SET attestation_reversal_status = 'skipped'
    WHERE id = p_dispute_id;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.close_fiat_dispute(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_fiat_dispute(UUID, TEXT) TO service_role;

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

  SELECT id, amount_cents, currency, processor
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
  WHERE processor = v_donation.processor
    AND processor_dispute_id = btrim(p_processor_dispute_id);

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
    v_donation.processor,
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
  v_current TEXT;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  SELECT status INTO v_current
  FROM public.fiat_disputes
  WHERE id = p_dispute_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  IF v_current NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Dispute % is already %', p_dispute_id, v_current;
  END IF;

  RETURN public.close_fiat_dispute(p_dispute_id, p_status);
END;
$$;

-- Record or update a dispute reported by the processor. Safe to call again for
-- the same dispute: the hold is opened once, and a resolved dispute is never
-- reopened. Returns found = false when the gift is not recorded yet, so the
-- webhook can ask the processor to send the event again later.
CREATE OR REPLACE FUNCTION public.record_processor_dispute(
  p_processor            TEXT,
  p_processor_dispute_id TEXT,
  p_transaction_id       TEXT,
  p_amount_minor         BIGINT,
  p_currency             TEXT,
  p_status               TEXT DEFAULT 'open',
  p_reason               TEXT DEFAULT NULL,
  p_dispute_fee_cents    BIGINT DEFAULT 0,
  p_payload              JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_donation RECORD;
  v_existing RECORD;
  v_dispute  UUID;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Unsupported open dispute status %', p_status;
  END IF;

  IF p_processor_dispute_id IS NULL OR length(btrim(p_processor_dispute_id)) = 0
     OR p_transaction_id IS NULL OR length(btrim(p_transaction_id)) = 0 THEN
    RAISE EXCEPTION 'processor_dispute_id and transaction_id are required';
  END IF;

  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'amount_minor must be positive';
  END IF;

  IF p_dispute_fee_cents IS NULL OR p_dispute_fee_cents < 0 THEN
    RAISE EXCEPTION 'dispute_fee_cents must be zero or positive';
  END IF;

  -- The lock on the gift makes simultaneous events for it wait their turn.
  SELECT fd.id, fd.amount_cents, fd.currency
  INTO v_donation
  FROM public.fiat_donations fd
  WHERE fd.processor = p_processor
    AND fd.transaction_id = btrim(p_transaction_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT d.id, d.donation_id, d.status
  INTO v_existing
  FROM public.fiat_disputes d
  WHERE d.processor = p_processor
    AND d.processor_dispute_id = btrim(p_processor_dispute_id)
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.donation_id <> v_donation.id THEN
      RAISE EXCEPTION 'Dispute % belongs to another donation', p_processor_dispute_id;
    END IF;

    IF v_existing.status NOT IN ('open', 'under_review') THEN
      RETURN jsonb_build_object('found', true, 'dispute_id', v_existing.id,
        'already_recorded', true, 'status', v_existing.status);
    END IF;

    -- An event that arrives late must not move the dispute backwards.
    UPDATE public.fiat_disputes
    SET status = CASE WHEN v_existing.status = 'under_review' THEN 'under_review' ELSE p_status END,
        dispute_reason = COALESCE(NULLIF(btrim(p_reason), ''), dispute_reason),
        processor_response = COALESCE(p_payload, processor_response),
        updated_at = now()
    WHERE id = v_existing.id;

    RETURN jsonb_build_object('found', true, 'already_recorded', true)
      || public.open_fiat_dispute_hold(v_existing.id, p_dispute_fee_cents);
  END IF;

  IF upper(p_currency) IS DISTINCT FROM upper(v_donation.currency) THEN
    RAISE EXCEPTION 'Dispute currency % does not match the donation currency %', p_currency, v_donation.currency;
  END IF;

  IF p_amount_minor > v_donation.amount_cents THEN
    RAISE EXCEPTION 'Disputed amount % exceeds the donation amount %', p_amount_minor, v_donation.amount_cents;
  END IF;

  INSERT INTO public.fiat_disputes (
    donation_id, amount_cents, currency, processor, processor_dispute_id,
    dispute_reason, status, processor_response
  )
  VALUES (
    v_donation.id, p_amount_minor, v_donation.currency, p_processor, btrim(p_processor_dispute_id),
    NULLIF(btrim(p_reason), ''), p_status, p_payload
  )
  RETURNING id INTO v_dispute;

  RETURN jsonb_build_object('found', true, 'already_recorded', false)
    || public.open_fiat_dispute_hold(v_dispute, p_dispute_fee_cents);
END;
$$;

REVOKE ALL ON FUNCTION public.record_processor_dispute(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, BIGINT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_processor_dispute(TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, BIGINT, JSONB) TO service_role;

-- Apply the processor's outcome once. A second, different outcome changes
-- nothing and returns conflict = true, for a person to review.
CREATE OR REPLACE FUNCTION public.resolve_processor_dispute(
  p_processor            TEXT,
  p_processor_dispute_id TEXT,
  p_status               TEXT,
  p_payload              JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dispute RECORD;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('resolved_won', 'resolved_lost', 'resolved_settled') THEN
    RAISE EXCEPTION 'Unsupported dispute resolution %', p_status;
  END IF;

  SELECT d.id, d.status
  INTO v_dispute
  FROM public.fiat_disputes d
  WHERE d.processor = p_processor
    AND d.processor_dispute_id = btrim(p_processor_dispute_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF v_dispute.status NOT IN ('open', 'under_review') THEN
    RETURN jsonb_build_object('found', true, 'dispute_id', v_dispute.id,
      'already_resolved', true, 'status', v_dispute.status,
      'conflict', v_dispute.status <> p_status);
  END IF;

  UPDATE public.fiat_disputes
  SET processor_response = COALESCE(p_payload, processor_response)
  WHERE id = v_dispute.id;

  RETURN jsonb_build_object('found', true, 'already_resolved', false, 'status', p_status)
    || public.close_fiat_dispute(v_dispute.id, p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_processor_dispute(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_processor_dispute(TEXT, TEXT, TEXT, JSONB) TO service_role;
