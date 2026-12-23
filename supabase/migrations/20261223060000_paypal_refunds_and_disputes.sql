-- =============================================================================
-- PayPal migration, PR 1.3 (A): webhook events, partial refunds, dispute fees
--
-- fiat_donations.refunded_minor is how much of a gift went back to the donor.
-- The gift becomes 'refunded' only when all of it did; until then it stays
-- 'completed' and can be forwarded.
--
-- What the charity must give back (PPA 9.5(e), 9.6):
--   * Gift already granted: a hold for the amount returned, as before.
--   * Not granted, part returned: the gift is still forwarded in full, and a
--     hold for the returned part comes off the same or a later grant.
--   * Not granted, all returned: the gift is never forwarded, so its holds are
--     taken back. Only a dispute fee stays. Before this migration a dispute
--     lost before the grant cost the charity the gift twice.
--   * Returned while disputed: the dispute hold already covers it, so there is
--     no second hold, and the dispute can only end as settled. What counts is
--     when the refund was completed, not when it was started.
-- =============================================================================

ALTER TABLE public.fiat_donations
  ADD COLUMN IF NOT EXISTS refunded_minor BIGINT NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.fiat_donations.refunded_minor IS
  'Part of amount_cents returned to the donor by refunds and lost disputes, in the same units.';

ALTER TABLE public.fiat_refunds
  ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;

COMMENT ON COLUMN public.fiat_refunds.finalized_at IS
  'When finalize_fiat_refund did the bookkeeping. A completed refund without it needs attention.';

-- One row per refund, however often the admin page and the webhook report it.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiat_refunds_processor_refund
  ON public.fiat_refunds (processor, processor_refund_id)
  WHERE processor_refund_id IS NOT NULL AND processor_refund_id <> '';

ALTER TABLE public.fiat_disputes
  ADD COLUMN IF NOT EXISTS dispute_fee_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS hold_opened_at TIMESTAMPTZ;

COMMENT ON COLUMN public.fiat_disputes.hold_opened_at IS
  'When open_fiat_dispute_hold fixed the hold. Refunds finalized later are covered by it.';

COMMENT ON COLUMN public.fiat_disputes.review_note IS
  'Set when the processor''s outcome needs a person to decide. Cleared when the dispute is resolved.';

ALTER TABLE public.disbursement_holds
  ADD COLUMN IF NOT EXISTS fee_only BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.disbursement_holds.fee_only IS
  'True when the hold recovers only a dispute fee. A dispute can have more than one hold.';

-- -----------------------------------------------------------------------------
-- 1. Webhook events
-- -----------------------------------------------------------------------------
ALTER TABLE public.paypal_webhook_events
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- 'claimed': the caller must apply the event. 'done': already applied.
-- 'busy': another request is applying it now.
CREATE OR REPLACE FUNCTION public.claim_paypal_event(
  p_event_id    TEXT,
  p_event_type  TEXT,
  p_resource_id TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status TEXT;
BEGIN
  INSERT INTO public.paypal_webhook_events AS e (event_id, event_type, resource_id)
  VALUES (p_event_id, p_event_type, p_resource_id)
  ON CONFLICT (event_id) DO UPDATE
    SET status = 'processing', attempts = e.attempts + 1, claimed_at = now(), last_error = NULL
    WHERE e.status = 'failed'
       OR (e.status = 'processing' AND e.claimed_at < now() - INTERVAL '5 minutes')
  RETURNING e.status INTO v_status;

  IF FOUND THEN
    RETURN 'claimed';
  END IF;

  SELECT e.status INTO v_status
  FROM public.paypal_webhook_events e
  WHERE e.event_id = p_event_id;

  RETURN CASE WHEN v_status = 'processed' THEN 'done' ELSE 'busy' END;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_paypal_event(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_paypal_event(TEXT, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Settlement that arrives after the gift
-- -----------------------------------------------------------------------------
-- Fills in the USD amounts once. A gift without them is never forwarded.
CREATE OR REPLACE FUNCTION public.set_paypal_settlement(
  p_capture_id TEXT,
  p_settlement JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_settlement ->> 'settled_gross_minor' IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.fiat_donations fd
  SET settlement_currency = p_settlement ->> 'settlement_currency',
      settled_gross_minor = (p_settlement ->> 'settled_gross_minor')::BIGINT,
      processor_fee_minor = (p_settlement ->> 'processor_fee_minor')::BIGINT,
      net_minor = (p_settlement ->> 'net_minor')::BIGINT,
      exchange_rate = (p_settlement ->> 'exchange_rate')::NUMERIC
  WHERE fd.processor = 'paypal'
    AND fd.transaction_id = p_capture_id
    AND fd.settled_gross_minor IS NULL;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.set_paypal_settlement(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_paypal_settlement(TEXT, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- 3. How much of a gift was returned
-- -----------------------------------------------------------------------------
-- Updates refunded_minor and the status from the finalized refunds and lost
-- disputes. Returns true when nothing of the gift is left.
CREATE OR REPLACE FUNCTION public.apply_fiat_gift_reversals(p_donation_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift     RECORD;
  v_dispute  RECORD;
  v_returned BIGINT;
  v_fee      BIGINT;
BEGIN
  SELECT fd.id, fd.amount_cents, fd.charity_id
  INTO v_gift
  FROM public.fiat_donations fd
  WHERE fd.id = p_donation_id
  FOR UPDATE;

  SELECT COALESCE((SELECT SUM(fr.amount_cents) FROM public.fiat_refunds fr
                   WHERE fr.donation_id = p_donation_id
                     AND fr.status = 'completed' AND fr.finalized_at IS NOT NULL), 0)
       + COALESCE((SELECT SUM(d.amount_cents) FROM public.fiat_disputes d
                   WHERE d.donation_id = p_donation_id AND d.status = 'resolved_lost'), 0)
  INTO v_returned;

  UPDATE public.fiat_donations
  SET refunded_minor = LEAST(v_returned, v_gift.amount_cents),
      status = CASE WHEN v_returned >= v_gift.amount_cents THEN 'refunded' ELSE status END
  WHERE id = p_donation_id;

  IF v_returned < v_gift.amount_cents THEN
    RETURN false;
  END IF;

  IF v_gift.charity_id IS NULL OR public.fiat_donation_is_granted(p_donation_id) THEN
    RETURN true;
  END IF;

  -- The charity will never receive this gift, so it owes nothing for it. A hold
  -- already netted from a grant of other gifts is paid back.
  UPDATE public.disbursement_holds dh
  SET status = CASE dh.status WHEN 'active' THEN 'released' ELSE 'credit_due' END,
      released_at = now(),
      note = COALESCE(dh.note, '') || ' | gift returned before it was granted'
  WHERE dh.status IN ('active', 'applied')
    AND NOT dh.fee_only
    AND (dh.refund_id IN (SELECT fr.id FROM public.fiat_refunds fr WHERE fr.donation_id = p_donation_id)
      OR dh.dispute_id IN (SELECT d.id FROM public.fiat_disputes d WHERE d.donation_id = p_donation_id));

  FOR v_dispute IN
    SELECT d.id, d.dispute_fee_cents
    FROM public.fiat_disputes d
    WHERE d.donation_id = p_donation_id
      AND d.status <> 'resolved_won'
      AND d.dispute_fee_cents > 0
  LOOP
    SELECT v_dispute.dispute_fee_cents - COALESCE(SUM(dh.hold_amount_cents), 0)
    INTO v_fee
    FROM public.disbursement_holds dh
    WHERE dh.dispute_id = v_dispute.id AND dh.fee_only AND dh.status IN ('active', 'applied');

    IF v_fee > 0 THEN
      INSERT INTO public.disbursement_holds (
        charity_id, dispute_id, hold_amount_cents, currency, status, fee_only, note
      )
      VALUES (
        v_gift.charity_id, v_dispute.id, v_fee, 'USD', 'active', true,
        'Dispute fee under PPA 9.5(e) and 9.6'
      );
    END IF;
  END LOOP;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_fiat_gift_reversals(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_fiat_gift_reversals(UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. Refunds
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_fiat_refund(p_refund_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_refund     RECORD;
  v_donation   RECORD;
  v_granted    BOOLEAN;
  v_full       BOOLEAN;
  v_since      TIMESTAMPTZ;
  v_disputed   BIGINT;
  v_used       BIGINT;
  v_uncovered  BIGINT;
  v_recovery   BIGINT := 0;
  v_hold_id    UUID;
BEGIN
  SELECT fr.donation_id INTO v_refund FROM public.fiat_refunds fr WHERE fr.id = p_refund_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund % not found', p_refund_id;
  END IF;

  -- The gift is always locked first, so refunds and disputes for it take turns.
  SELECT fd.id, fd.charity_id INTO v_donation
  FROM public.fiat_donations fd
  WHERE fd.id = v_refund.donation_id
  FOR UPDATE;

  SELECT fr.id, fr.donation_id, fr.amount_cents, fr.status, fr.finalized_at
  INTO v_refund
  FROM public.fiat_refunds fr
  WHERE fr.id = p_refund_id
  FOR UPDATE;

  IF v_refund.status <> 'completed' THEN
    RAISE EXCEPTION 'Refund % is %, not completed', p_refund_id, v_refund.status;
  END IF;

  v_granted := public.fiat_donation_is_granted(v_refund.donation_id);

  IF v_refund.finalized_at IS NOT NULL THEN
    SELECT dh.id, dh.hold_amount_cents INTO v_hold_id, v_recovery
    FROM public.disbursement_holds dh
    WHERE dh.refund_id = p_refund_id;

    RETURN jsonb_build_object('refund_id', p_refund_id, 'granted', v_granted,
      'hold_id', v_hold_id, 'recovery_cents', COALESCE(v_recovery, 0), 'already_finalized', true);
  END IF;

  -- The part of this refund that an open dispute hold already covers.
  SELECT MIN(d.hold_opened_at), COALESCE(SUM(d.amount_cents), 0)
  INTO v_since, v_disputed
  FROM public.fiat_disputes d
  WHERE d.donation_id = v_refund.donation_id
    AND d.status IN ('open', 'under_review', 'resolved_settled')
    AND d.hold_opened_at IS NOT NULL;

  SELECT COALESCE(SUM(fr.amount_cents), 0) INTO v_used
  FROM public.fiat_refunds fr
  WHERE fr.donation_id = v_refund.donation_id
    AND fr.finalized_at IS NOT NULL
    AND fr.finalized_at >= v_since;

  v_uncovered := GREATEST(0, v_refund.amount_cents - GREATEST(0, v_disputed - v_used));

  -- Attestations are OUT of MVP (spec section 2): nothing to reverse on-chain.
  -- clock_timestamp, because now() can be from before the wait for the lock.
  UPDATE public.fiat_refunds
  SET attestation_reversal_status = 'skipped', finalized_at = clock_timestamp()
  WHERE id = p_refund_id;

  v_full := public.apply_fiat_gift_reversals(v_refund.donation_id);

  IF v_donation.charity_id IS NOT NULL AND v_uncovered > 0 AND (v_granted OR NOT v_full) THEN
    v_recovery := public.fiat_recovery_amount_cents(
      public.fiat_usd_share_cents(v_refund.donation_id, v_uncovered), 0);

    IF v_recovery > 0 THEN
      INSERT INTO public.disbursement_holds (
        charity_id, refund_id, hold_amount_cents, currency, status, note
      )
      VALUES (
        v_donation.charity_id, p_refund_id, v_recovery, 'USD', 'active',
        CASE WHEN v_granted THEN 'Post-grant refund' ELSE 'Partial refund' END
          || ' recovery under PPA 9.5(e) and 9.6 for donation ' || v_refund.donation_id
      )
      RETURNING id INTO v_hold_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('refund_id', p_refund_id, 'granted', v_granted, 'partial', NOT v_full,
    'hold_id', v_hold_id, 'recovery_cents', v_recovery, 'already_finalized', false);
END;
$$;

-- Refunds what is left of a gift. When an earlier PayPal request got no answer,
-- returns the same refund with resumed = true: PayPal recognises its id and
-- does not refund twice.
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
  v_resumed   BOOLEAN := false;
  v_refund_id UUID;
  v_amount    BIGINT;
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

  SELECT id, amount_cents, refunded_minor, currency, status, processor, transaction_id, charity_id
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

  v_granted := public.fiat_donation_is_granted(p_donation_id);
  v_amount := v_donation.amount_cents - v_donation.refunded_minor;

  SELECT id, status, processor, processor_refund_id, amount_cents INTO v_existing
  FROM public.fiat_refunds
  WHERE donation_id = p_donation_id
    AND status NOT IN ('failed', 'denied')
    AND finalized_at IS NULL
  ORDER BY created_at
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.processor <> 'paypal'
       OR v_existing.status NOT IN ('approved', 'processing')
       OR COALESCE(v_existing.processor_refund_id, '') <> '' THEN
      RETURN jsonb_build_object('success', false, 'error',
        'A refund already exists for this donation (refund_id: ' || v_existing.id
        || ', status: ' || v_existing.status || ')');
    END IF;
    v_resumed := true;
    v_refund_id := v_existing.id;
    v_amount := v_existing.amount_cents;
  ELSE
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
      p_donation_id, v_amount, v_donation.currency, p_reason, p_category,
      'approved', v_donation.processor, p_admin_user_id
    )
    RETURNING id INTO v_refund_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'refund_id', v_refund_id,
    'resumed', v_resumed,
    'donation_id', p_donation_id,
    'amount_cents', v_amount,
    'currency', v_donation.currency,
    'processor', v_donation.processor,
    'transaction_id', v_donation.transaction_id,
    'refund_category', p_category,
    'granted', v_granted,
    'recovery_required', v_granted
  );
END;
$$;

-- Records what PayPal says about a refund, whether an admin started it here
-- (p_local_refund_id) or someone did in PayPal. Safe to repeat. completed_now
-- is true for exactly one caller, which sends the donor's notice.
CREATE OR REPLACE FUNCTION public.record_paypal_refund(
  p_capture_id       TEXT,
  p_paypal_refund_id TEXT,
  p_amount_minor     BIGINT,
  p_currency         TEXT,
  p_status           TEXT,
  p_local_refund_id  UUID DEFAULT NULL,
  p_payload          JSONB DEFAULT NULL,
  p_reason           TEXT DEFAULT 'Refund made in PayPal'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift   RECORD;
  v_refund RECORD;
  v_final  JSONB := '{}'::jsonb;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('processing', 'completed', 'failed') THEN
    RAISE EXCEPTION 'Unsupported refund status %', p_status;
  END IF;
  IF COALESCE(p_paypal_refund_id, '') = '' THEN
    RAISE EXCEPTION 'PayPal refund id is required';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'amount_minor must be positive';
  END IF;

  SELECT fd.id, fd.currency, fd.donor_email, fd.donor_name
  INTO v_gift
  FROM public.fiat_donations fd
  WHERE fd.processor = 'paypal' AND fd.transaction_id = p_capture_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;
  IF upper(p_currency) IS DISTINCT FROM upper(v_gift.currency) THEN
    RAISE EXCEPTION 'Refund currency % does not match the donation currency %', p_currency, v_gift.currency;
  END IF;

  SELECT fr.id, fr.status INTO v_refund
  FROM public.fiat_refunds fr
  WHERE fr.donation_id = v_gift.id
    AND fr.processor = 'paypal'
    AND (fr.processor_refund_id = p_paypal_refund_id
      OR (fr.id = p_local_refund_id AND COALESCE(fr.processor_refund_id, '') = ''))
  ORDER BY (fr.processor_refund_id = p_paypal_refund_id) DESC NULLS LAST
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.fiat_refunds (
      donation_id, amount_cents, currency, reason, refund_category, status, processor
    )
    VALUES (
      v_gift.id, p_amount_minor, v_gift.currency, p_reason, 'processor_initiated', 'processing', 'paypal'
    )
    RETURNING id, status INTO v_refund;
  END IF;

  IF v_refund.status = 'completed' THEN
    RETURN jsonb_build_object('found', true, 'refund_id', v_refund.id,
      'completed_now', false, 'conflict', p_status <> 'completed');
  END IF;

  UPDATE public.fiat_refunds
  SET status = p_status,
      amount_cents = p_amount_minor,
      processor_refund_id = p_paypal_refund_id,
      processor_response = COALESCE(p_payload, processor_response),
      refunded_at = CASE WHEN p_status = 'completed' THEN now() ELSE refunded_at END
  WHERE id = v_refund.id;

  IF p_status = 'completed' THEN
    v_final := public.finalize_fiat_refund(v_refund.id);
  END IF;

  RETURN v_final || jsonb_build_object('found', true, 'refund_id', v_refund.id,
    'completed_now', p_status = 'completed', 'conflict', false,
    'donation_id', v_gift.id, 'donor_email', v_gift.donor_email, 'donor_name', v_gift.donor_name);
END;
$$;

REVOKE ALL ON FUNCTION public.record_paypal_refund(TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_paypal_refund(TEXT, TEXT, BIGINT, TEXT, TEXT, UUID, JSONB, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Disputes
-- -----------------------------------------------------------------------------
-- The processor often reports its fee after the dispute, so a repeated call
-- with a higher fee adds the difference.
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
  v_part    BIGINT;
  v_amount  BIGINT;
  v_extra   BIGINT;
BEGIN
  -- Take turns with refunds of the same gift.
  PERFORM 1
  FROM public.fiat_donations fd
  WHERE fd.id = (SELECT d.donation_id FROM public.fiat_disputes d WHERE d.id = p_dispute_id)
  FOR UPDATE;

  SELECT d.id, d.donation_id, d.amount_cents, d.dispute_fee_cents,
         fd.charity_id, fd.amount_cents AS gift_amount, fd.refunded_minor
  INTO v_dispute
  FROM public.fiat_disputes d
  JOIN public.fiat_donations fd ON fd.id = d.donation_id
  WHERE d.id = p_dispute_id
  FOR UPDATE OF d;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  v_extra := GREATEST(0, COALESCE(p_dispute_fee_cents, 0) - v_dispute.dispute_fee_cents);

  UPDATE public.fiat_disputes
  SET dispute_fee_cents = dispute_fee_cents + v_extra,
      hold_opened_at = COALESCE(hold_opened_at, clock_timestamp())
  WHERE id = p_dispute_id;

  IF v_dispute.charity_id IS NULL THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', NULL, 'hold_cents', 0);
  END IF;

  SELECT dh.id INTO v_hold_id
  FROM public.disbursement_holds dh
  WHERE dh.dispute_id = p_dispute_id
  ORDER BY dh.fee_only, dh.created_at
  LIMIT 1;

  IF FOUND THEN
    IF v_extra > 0 THEN
      UPDATE public.disbursement_holds
      SET hold_amount_cents = hold_amount_cents + v_extra
      WHERE id = (SELECT dh.id FROM public.disbursement_holds dh
                  WHERE dh.dispute_id = p_dispute_id AND dh.status = 'active'
                  ORDER BY dh.fee_only LIMIT 1);
      IF NOT FOUND THEN
        INSERT INTO public.disbursement_holds (
          charity_id, dispute_id, hold_amount_cents, currency, status, fee_only, note
        )
        VALUES (
          v_dispute.charity_id, p_dispute_id, v_extra, 'USD', 'active', true,
          'Dispute fee under PPA 9.5(e) and 9.6'
        );
      END IF;
    END IF;

    SELECT COALESCE(SUM(dh.hold_amount_cents), 0) INTO v_amount
    FROM public.disbursement_holds dh
    WHERE dh.dispute_id = p_dispute_id AND dh.status IN ('active', 'applied');

    UPDATE public.fiat_disputes SET net_amount_cents = v_amount WHERE id = p_dispute_id;

    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
      'hold_cents', v_amount, 'already_open', true);
  END IF;

  -- What was already refunded has its own hold, or was never granted.
  v_part := LEAST(v_dispute.amount_cents, v_dispute.gift_amount - v_dispute.refunded_minor);
  v_amount := public.fiat_recovery_amount_cents(
    CASE WHEN v_part > 0 THEN public.fiat_usd_share_cents(v_dispute.donation_id, v_part) ELSE 0 END,
    v_dispute.dispute_fee_cents + v_extra);

  UPDATE public.fiat_disputes
  SET net_amount_cents = v_amount
  WHERE id = p_dispute_id;

  IF v_amount > 0 THEN
    INSERT INTO public.disbursement_holds (
      charity_id, dispute_id, hold_amount_cents, currency, status, fee_only, note
    )
    VALUES (
      v_dispute.charity_id, p_dispute_id, v_amount, 'USD', 'active', v_part <= 0,
      'Dispute hold under PPA 9.5(e) and 9.6'
    )
    RETURNING id INTO v_hold_id;
  END IF;

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold_id,
    'hold_cents', v_amount, 'already_open', false);
END;
$$;

-- Same rules as before, for every hold of the dispute.
CREATE OR REPLACE FUNCTION public.resolve_fiat_dispute_hold(
  p_dispute_id UUID,
  p_status     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
BEGIN
  IF p_status NOT IN ('resolved_won', 'resolved_lost', 'resolved_settled') THEN
    RAISE EXCEPTION 'Unsupported dispute resolution %', p_status;
  END IF;

  UPDATE public.fiat_disputes
  SET status = p_status, resolved_at = now(), review_note = NULL
  WHERE id = p_dispute_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute % not found', p_dispute_id;
  END IF;

  IF p_status = 'resolved_won' THEN
    UPDATE public.disbursement_holds
    SET status = CASE status WHEN 'active' THEN 'released' ELSE 'credit_due' END,
        released_at = now(),
        note = COALESCE(note, '') || ' | dispute won'
    WHERE dispute_id = p_dispute_id AND status IN ('active', 'applied');
  END IF;

  SELECT dh.id, dh.status INTO v_hold
  FROM public.disbursement_holds dh
  WHERE dh.dispute_id = p_dispute_id
  ORDER BY dh.fee_only, dh.created_at
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_status', NULL);
  END IF;

  IF p_status <> 'resolved_won' THEN
    UPDATE public.fiat_disputes
    SET netting_note = 'Dispute ' || p_status || '; hold stands and is netted from grants'
    WHERE id = p_dispute_id;
  END IF;

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'hold_id', v_hold.id, 'hold_status', v_hold.status);
END;
$$;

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
  v_dispute RECORD;
  v_status  TEXT := p_status;
  v_result  JSONB;
BEGIN
  SELECT d.donation_id, d.hold_opened_at INTO v_dispute
  FROM public.fiat_disputes d
  WHERE d.id = p_dispute_id;

  PERFORM 1 FROM public.fiat_donations fd WHERE fd.id = v_dispute.donation_id FOR UPDATE;

  -- A refund completed during the dispute has no hold of its own, so the dispute's
  -- hold must stand whatever the outcome is called.
  IF p_status IN ('resolved_won', 'resolved_lost') AND EXISTS (
    SELECT 1 FROM public.fiat_refunds fr
    WHERE fr.donation_id = v_dispute.donation_id
      AND fr.status = 'completed'
      AND fr.finalized_at >= v_dispute.hold_opened_at
  ) THEN
    v_status := 'resolved_settled';
  END IF;

  v_result := public.resolve_fiat_dispute_hold(p_dispute_id, v_status);

  IF v_status = 'resolved_lost' THEN
    PERFORM public.apply_fiat_gift_reversals(v_dispute.donation_id);

    -- Attestations are OUT of MVP (spec section 2): nothing to reverse on-chain.
    UPDATE public.fiat_disputes
    SET attestation_reversal_status = 'skipped'
    WHERE id = p_dispute_id;
  END IF;

  RETURN v_result || jsonb_build_object('status', v_status);
END;
$$;

-- As before, except that a dispute already ended as settled is not a conflict.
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
  v_donation UUID;
  v_dispute  RECORD;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('resolved_won', 'resolved_lost', 'resolved_settled') THEN
    RAISE EXCEPTION 'Unsupported dispute resolution %', p_status;
  END IF;

  SELECT d.donation_id INTO v_donation
  FROM public.fiat_disputes d
  WHERE d.processor = p_processor
    AND d.processor_dispute_id = btrim(p_processor_dispute_id);

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  PERFORM 1 FROM public.fiat_donations fd WHERE fd.id = v_donation FOR UPDATE;

  SELECT d.id, d.status INTO v_dispute
  FROM public.fiat_disputes d
  WHERE d.processor = p_processor
    AND d.processor_dispute_id = btrim(p_processor_dispute_id)
  FOR UPDATE;

  IF v_dispute.status NOT IN ('open', 'under_review') THEN
    RETURN jsonb_build_object('found', true, 'dispute_id', v_dispute.id,
      'already_resolved', true, 'status', v_dispute.status,
      'conflict', v_dispute.status NOT IN (p_status, 'resolved_settled'));
  END IF;

  UPDATE public.fiat_disputes
  SET processor_response = COALESCE(p_payload, processor_response)
  WHERE id = v_dispute.id;

  RETURN jsonb_build_object('found', true, 'already_resolved', false)
    || public.close_fiat_dispute(v_dispute.id, p_status);
END;
$$;

-- Ask a person to look at a dispute. The hold stays until an admin resolves it.
CREATE OR REPLACE FUNCTION public.flag_processor_dispute(
  p_processor            TEXT,
  p_processor_dispute_id TEXT,
  p_note                 TEXT
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  UPDATE public.fiat_disputes
  SET review_note = p_note
  WHERE processor = p_processor
    AND processor_dispute_id = btrim(p_processor_dispute_id);
$$;

REVOKE ALL ON FUNCTION public.flag_processor_dispute(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.flag_processor_dispute(TEXT, TEXT, TEXT) TO service_role;
