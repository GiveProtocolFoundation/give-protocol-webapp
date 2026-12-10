-- =============================================================================
-- MVP-OPS-06: align fiat refund rules with MVP spec v0.9 and PPA v3.1
--
-- Migration 20261110000000 shipped admin_process_refund with a 30-day refund
-- window. Spec v0.9 retired the 30-day values; the operative rules are
-- MVP-OPS-06 item 2 and PPA Sections 9.5 to 9.7:
--   * No donor has a right to a refund on request (a change of mind is declined).
--   * A duplicate, erroneous, or unauthorized charge can be refunded at any time.
--   * A gift made by mistake or in the wrong amount, or after a material change
--     in the donor's circumstances, can be refunded at the Foundation's
--     discretion, only before the contribution is granted.
--   * A refund before the grant removes the gift from the amount owed; a refund
--     after the grant is recovered from the charity (PPA 9.6), in the amount
--     set by PPA 9.5(e): the amount refunded plus any processor dispute fee,
--     less the Platform Fee the Foundation holds on that contribution.
--
-- Changes:
--   1. fiat_refunds.refund_category records which rule a refund was made under.
--   2. platform_config.platform_fee_bps (50 = 0.5%, MVP-OPS-03).
--   3. admin_process_refund is replaced: the 30-day window is removed, a
--      qualifying category is required, and discretionary categories are
--      refused once the contribution is part of a forwarding grant. It also
--      stops reading fiat_donations.payment_processor, a column that does not
--      exist; the processor is derived from payment_method.
--   4. finalize_fiat_refund(refund_id): one place, used by process-refund and
--      helcim-webhook, that marks the donation refunded and, only when the
--      contribution was already granted, creates the PPA 9.5(e) recovery hold.
--      It marks attestation reversal 'skipped' (attestations are OUT of MVP,
--      spec section 2).
--
-- Not in this migration (next steps): consuming holds when a forwarding run
-- nets them, ledger postings for refunds and holds, dispute fees, Giving
-- Account deposits (no Giving Account tables exist yet).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Refund category
-- -----------------------------------------------------------------------------
ALTER TABLE public.fiat_refunds
  ADD COLUMN IF NOT EXISTS refund_category TEXT;

ALTER TABLE public.fiat_refunds
  DROP CONSTRAINT IF EXISTS fiat_refunds_refund_category_check;

ALTER TABLE public.fiat_refunds
  ADD CONSTRAINT fiat_refunds_refund_category_check
    CHECK (refund_category IS NULL OR refund_category IN (
      'duplicate_charge',     -- any time (MVP-OPS-06 item 2)
      'erroneous_charge',     -- any time
      'unauthorized_charge',  -- any time
      'donor_mistake',        -- made by mistake or in the wrong amount; before grant only
      'donor_circumstances',  -- material change in the donor's circumstances; before grant only
      'processor_initiated'   -- refund made at the processor outside the app, recorded by webhook
    ));

COMMENT ON COLUMN public.fiat_refunds.refund_category IS
  'Rule the refund was made under (MVP-OPS-06 item 2, PPA 9.7). donor_mistake and donor_circumstances are allowed only before the contribution is granted.';

COMMENT ON COLUMN public.fiat_refunds.denial_reason IS
  'Reason a refund request was declined.';

-- -----------------------------------------------------------------------------
-- 2. Platform fee rate (MVP-OPS-03: 0.5% on fiat grants)
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_config (key, value, description) VALUES
  ('platform_fee_bps', '50'::jsonb,
   'Platform Fee in basis points on fiat contributions granted (MVP-OPS-03, PPA 10.1). Used for the PPA 9.5(e) recovery amount.')
ON CONFLICT (key) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 3. Helpers
-- -----------------------------------------------------------------------------

-- True once a contribution is part of a forwarding grant (any status past
-- pending). Discretionary refunds are refused from this point, and any refund
-- from this point is recovered from the charity.
CREATE OR REPLACE FUNCTION public.fiat_donation_is_granted(p_donation_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
           SELECT 1
           FROM public.fiat_forwarding_grant_donations fgd
           WHERE fgd.donation_id = p_donation_id
             AND fgd.is_active = true
         )
      OR EXISTS (
           SELECT 1
           FROM public.fiat_donations fd
           WHERE fd.id = p_donation_id
             AND fd.disbursement_status <> 'pending'
         );
$$;

REVOKE ALL ON FUNCTION public.fiat_donation_is_granted(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_donation_is_granted(UUID) TO service_role;

-- PPA 9.5(e): amount refunded or debited, plus any processor dispute fee, less
-- the Platform Fee held on that contribution. Never negative.
CREATE OR REPLACE FUNCTION public.fiat_recovery_amount_cents(
  p_refunded_cents    BIGINT,
  p_dispute_fee_cents BIGINT DEFAULT 0
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bps INTEGER := 50;
  v_val JSONB;
BEGIN
  SELECT pc.value INTO v_val FROM public.platform_config pc WHERE pc.key = 'platform_fee_bps';
  IF v_val IS NOT NULL THEN
    v_bps := (v_val #>> '{}')::INTEGER;
  END IF;

  RETURN GREATEST(
    0,
    COALESCE(p_refunded_cents, 0)
      + COALESCE(p_dispute_fee_cents, 0)
      - round(COALESCE(p_refunded_cents, 0) * v_bps / 10000.0)::BIGINT
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fiat_recovery_amount_cents(BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_recovery_amount_cents(BIGINT, BIGINT) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. admin_process_refund: replace the 30-day rule with the spec rules
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_process_refund(UUID, TEXT, UUID);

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
  v_processor TEXT;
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

  SELECT id, amount_cents, currency, status, payment_method, transaction_id, charity_id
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

  v_processor := CASE WHEN v_donation.payment_method = 'paypal' THEN 'paypal' ELSE 'helcim' END;

  INSERT INTO public.fiat_refunds (
    donation_id, amount_cents, currency, reason, refund_category,
    status, processor, initiated_by
  )
  VALUES (
    p_donation_id, v_donation.amount_cents, v_donation.currency, p_reason, p_category,
    'approved', v_processor, p_admin_user_id
  )
  RETURNING id INTO v_refund_id;

  RETURN jsonb_build_object(
    'success', true,
    'refund_id', v_refund_id,
    'donation_id', p_donation_id,
    'amount_cents', v_donation.amount_cents,
    'currency', v_donation.currency,
    'processor', v_processor,
    'transaction_id', v_donation.transaction_id,
    'refund_category', p_category,
    'granted', v_granted,
    'recovery_required', v_granted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_process_refund(UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_process_refund(UUID, TEXT, TEXT, UUID) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. finalize_fiat_refund: shared post-processor bookkeeping
-- -----------------------------------------------------------------------------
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
    v_recovery := public.fiat_recovery_amount_cents(v_refund.amount_cents, 0);

    IF v_recovery > 0 THEN
      INSERT INTO public.disbursement_holds (
        charity_id, refund_id, hold_amount_cents, currency, status, note
      )
      VALUES (
        v_donation.charity_id, p_refund_id, v_recovery, v_refund.currency, 'active',
        'Post-grant refund recovery under PPA 9.5(e) and 9.6 for donation ' || v_refund.donation_id
      )
      RETURNING id INTO v_hold_id;
    END IF;
  END IF;

  RETURN jsonb_build_object('refund_id', p_refund_id, 'granted', v_granted,
    'hold_id', v_hold_id, 'recovery_cents', v_recovery, 'already_finalized', false);
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_fiat_refund(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_fiat_refund(UUID) TO service_role;
