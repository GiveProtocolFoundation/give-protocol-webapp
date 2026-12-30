-- =============================================================================
-- Helcim takes card gifts again
--
-- Gifts, refunds and their bookkeeping keep the tables and rules made for
-- PayPal. Records of PayPal gifts are not changed, and PayPal refunds still
-- work through record_paypal_refund.
--
-- A Helcim payment is tied to its checkout session by invoice_number, a number
-- of ours that Helcim stores with the transaction.
-- =============================================================================

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ALTER COLUMN provider DROP DEFAULT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_checkout_sessions_invoice_number
  ON public.checkout_sessions (invoice_number)
  WHERE invoice_number IS NOT NULL;

COMMENT ON COLUMN public.checkout_sessions.invoice_number IS
  'Our number for a Helcim payment, such as GP-3F2A9C0D1B4E5F60.';

UPDATE public.charity_profiles
SET payment_processor = 'helcim'
WHERE payment_processor = 'paypal';

-- -----------------------------------------------------------------------------
-- 1. Gifts
--
-- Writes the gift, the consent and the session state together. The browser and
-- the webhook both lead here; whichever is second finds the same gift. A second
-- payment for the same session is not a second gift: it raises, so that the
-- webhook event stays open and an admin is alerted.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_helcim_gift(
  p_session_id     UUID,
  p_invoice_number TEXT,
  p_transaction_id TEXT,
  p_amount_minor   BIGINT,
  p_currency       TEXT,
  p_card_brand     TEXT DEFAULT NULL,
  p_card_last_four TEXT DEFAULT NULL,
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
  WHERE cs.id = p_session_id AND cs.provider = 'helcim'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Checkout session not found';
  END IF;
  IF COALESCE(p_transaction_id, '') = '' THEN
    RAISE EXCEPTION 'Transaction id is required';
  END IF;
  IF p_invoice_number IS NULL OR v_session.invoice_number IS DISTINCT FROM p_invoice_number THEN
    RAISE EXCEPTION 'Payment does not belong to this checkout session';
  END IF;
  IF v_session.total_minor IS DISTINCT FROM p_amount_minor
     OR upper(v_session.currency) IS DISTINCT FROM upper(p_currency) THEN
    RAISE EXCEPTION 'Paid amount does not match the checkout session';
  END IF;

  SELECT fd.id INTO v_donation
  FROM public.fiat_donations fd
  WHERE fd.processor = 'helcim' AND fd.transaction_id = p_transaction_id;

  IF FOUND THEN
    v_created := false;
  ELSE
    -- The lock on the session makes this safe against a payment at the same time.
    IF EXISTS (
      SELECT 1 FROM public.fiat_donations fd WHERE fd.checkout_session_id = v_session.id
    ) THEN
      RAISE EXCEPTION 'Transaction % is a second payment for invoice %; check it in Helcim',
        p_transaction_id, p_invoice_number;
    END IF;
    IF v_session.consent_version IS NULL OR v_session.consent_locale IS NULL THEN
      RAISE EXCEPTION 'Checkout session has no recorded consent';
    END IF;

    INSERT INTO public.fiat_donations (
      donor_id, donor_email, donor_name, donor_address, charity_id, cause_id, fund_id,
      cause_name, fund_name, amount_cents, currency, fee_covered,
      payment_method, card_type, card_last_four, processor, transaction_id,
      processor_order_id, checkout_session_id, funding_source,
      status, disbursement_status
    ) VALUES (
      v_session.donor_id, v_session.donor_email, v_session.donor_name,
      v_session.donor_address #>> '{}',
      v_session.charity_id, v_session.cause_id, v_session.fund_id,
      p_cause_name, p_fund_name, p_amount_minor, upper(p_currency),
      COALESCE(v_session.cover_fees, false),
      'card', p_card_brand, p_card_last_four, 'helcim', p_transaction_id,
      p_invoice_number, v_session.id, 'card',
      'completed', 'pending'
    )
    RETURNING id INTO v_donation;

    SELECT p.user_id INTO v_user FROM public.profiles p WHERE p.id = v_session.donor_id;

    INSERT INTO public.donation_consents (
      user_id, donor_email, charity_id, donation_type, donation_ref,
      consent_text_version, locale, consented_at
    ) VALUES (
      v_user, CASE WHEN v_user IS NULL THEN v_session.donor_email END,
      v_session.charity_id, 'fiat', p_transaction_id,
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

REVOKE ALL ON FUNCTION public.record_helcim_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helcim_gift(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Refunds
--
-- Records a refund that Helcim approved. An admin started it here
-- (p_local_refund_id and p_transaction_id), or the webhook reports it
-- (p_invoice_number). Helcim does not return our refund id, so the webhook's
-- refund is matched to one that is still waiting here for the same amount.
-- Safe to repeat: completed_now is true for one caller, which tells the donor.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_helcim_refund(
  p_invoice_number        TEXT,
  p_transaction_id        TEXT,
  p_refund_transaction_id TEXT,
  p_amount_minor          BIGINT,
  p_currency              TEXT,
  p_local_refund_id       UUID DEFAULT NULL,
  p_payload               JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift   RECORD;
  v_refund RECORD;
  v_final  JSONB;
BEGIN
  IF COALESCE(p_refund_transaction_id, '') = '' THEN
    RAISE EXCEPTION 'Refund transaction id is required';
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'amount_minor must be positive';
  END IF;

  SELECT fd.id, fd.currency, fd.donor_email, fd.donor_name, fd.transaction_id
  INTO v_gift
  FROM public.fiat_donations fd
  WHERE fd.processor = 'helcim'
    AND (fd.transaction_id = p_transaction_id OR fd.processor_order_id = p_invoice_number)
  ORDER BY fd.created_at
  LIMIT 1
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
    AND fr.processor = 'helcim'
    AND (fr.processor_refund_id = p_refund_transaction_id
      OR (COALESCE(fr.processor_refund_id, '') = ''
          AND (fr.id = p_local_refund_id
            OR (p_local_refund_id IS NULL
                AND fr.status IN ('approved', 'processing')
                AND fr.amount_cents = p_amount_minor))))
  ORDER BY (fr.processor_refund_id = p_refund_transaction_id) DESC NULLS LAST, fr.created_at
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.fiat_refunds (
      donation_id, amount_cents, currency, reason, refund_category, status, processor
    )
    VALUES (
      v_gift.id, p_amount_minor, v_gift.currency, 'Refund made in Helcim',
      'processor_initiated', 'processing', 'helcim'
    )
    RETURNING id, status INTO v_refund;
  END IF;

  IF v_refund.status = 'completed' THEN
    RETURN jsonb_build_object('found', true, 'refund_id', v_refund.id, 'completed_now', false);
  END IF;

  UPDATE public.fiat_refunds
  SET status = 'completed',
      amount_cents = p_amount_minor,
      processor_refund_id = p_refund_transaction_id,
      processor_response = COALESCE(p_payload, processor_response),
      refunded_at = now()
  WHERE id = v_refund.id;

  v_final := public.finalize_fiat_refund(v_refund.id);

  RETURN v_final || jsonb_build_object('found', true, 'refund_id', v_refund.id,
    'completed_now', true, 'donation_id', v_gift.id,
    'original_transaction_id', v_gift.transaction_id,
    'donor_email', v_gift.donor_email, 'donor_name', v_gift.donor_name);
END;
$$;

REVOKE ALL ON FUNCTION public.record_helcim_refund(TEXT, TEXT, TEXT, BIGINT, TEXT, UUID, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_helcim_refund(TEXT, TEXT, TEXT, BIGINT, TEXT, UUID, JSONB)
  TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Admin alerts: fiat_payment_alerts of 20261229030000, naming the processor
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiat_payment_alerts()
RETURNS TABLE (
  alert_type  TEXT,
  severity    TEXT,
  title       TEXT,
  description TEXT,
  entity_id   UUID,
  entity_type TEXT,
  created_at  TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  -- A person must decide the outcome. Once resolved, shown for two weeks.
  SELECT 'dispute_review', 'high', 'Payment Dispute Needs Review',
         'Dispute ' || d.processor_dispute_id || ': ' || d.review_note,
         d.id, 'fiat_dispute', d.opened_at
  FROM public.fiat_disputes d
  WHERE d.review_note IS NOT NULL
    AND (d.status IN ('open', 'under_review') OR d.updated_at > now() - INTERVAL '14 days')

  UNION ALL

  -- The processor refused or could not finish a refund, and nothing replaced it.
  SELECT 'refund_failed', 'high', 'Refund Failed',
         'Refund ' || fr.id || ' failed; the donor has not been refunded',
         fr.id, 'fiat_refund', fr.created_at
  FROM public.fiat_refunds fr
  WHERE fr.status = 'failed'
    AND fr.updated_at > now() - INTERVAL '14 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.fiat_refunds later
      WHERE later.donation_id = fr.donation_id
        AND later.created_at > fr.created_at
        AND later.status IN ('processing', 'completed')
    )

  UNION ALL

  -- No answer from the processor, or a bank refund that takes too long.
  SELECT 'refund_stuck', 'high', 'Refund Not Confirmed',
         'Refund ' || fr.id || ' is still ' || fr.status,
         fr.id, 'fiat_refund', fr.created_at
  FROM public.fiat_refunds fr
  WHERE (fr.status IN ('approved', 'processing') AND COALESCE(fr.processor_refund_id, '') = ''
         AND fr.updated_at < now() - INTERVAL '1 hour')
     OR (fr.status = 'processing' AND fr.updated_at < now() - INTERVAL '7 days')
     OR (fr.status = 'completed' AND fr.finalized_at IS NULL AND fr.updated_at < now() - INTERVAL '1 hour')

  UNION ALL

  -- The donor may have been charged without a gift record or receipt.
  SELECT 'payment_unrecorded', 'high', 'Payment Not Recorded',
         'Checkout ' || cs.id || CASE cs.provider
             WHEN 'helcim' THEN ' (Helcim invoice ' || COALESCE(cs.invoice_number, 'unknown')
             ELSE ' (PayPal order ' || COALESCE(cs.paypal_order_id, 'unknown')
           END || ') is still ' || cs.state,
         cs.id, 'checkout_session', cs.created_at
  FROM public.checkout_sessions cs
  WHERE cs.provider IN ('helcim', 'paypal')
    AND ((cs.state IN ('capturing', 'captured') AND cs.created_at < now() - INTERVAL '1 day')
      OR (cs.state = 'pending' AND cs.created_at < now() - INTERVAL '10 days'))

  UNION ALL

  -- The table holds the events of both processors; Helcim's ids are prefixed.
  SELECT 'paypal_event_failed', 'high',
         CASE WHEN e.event_id LIKE 'helcim:%' THEN 'Helcim' ELSE 'PayPal' END || ' Event Not Applied',
         e.event_type || ' event ' || e.event_id
           || CASE WHEN e.event_id LIKE 'helcim:%' THEN ' (transaction ' || COALESCE(e.resource_id, 'unknown') || ')' ELSE '' END
           || ' was not applied after ' || e.attempts || ' attempts',
         NULL::UUID, 'paypal_event', e.received_at
  FROM public.paypal_webhook_events e
  WHERE e.status <> 'processed'
    AND e.received_at < now() - INTERVAL '1 hour'

  UNION ALL

  -- Later grants will not cover what a charity owes, or did not within 60 days.
  SELECT 'recovery_to_invoice',
         CASE WHEN s.recover_by <= now() THEN 'high' ELSE 'medium' END,
         'Charity Can Be Invoiced',
         'Owes $' || to_char(s.invoiceable_cents / 100.0, 'FM999,999,990.00')
           || ' for refunds or disputes after a grant; 60 days end on ' || to_char(s.recover_by, 'YYYY-MM-DD'),
         s.charity_id, 'charity', s.owed_since
  FROM public.charity_recovery_status() s
  WHERE s.can_invoice

  UNION ALL

  SELECT 'recovery_invoice_overdue', 'high', 'Charity Invoice Overdue',
         'Invoice ' || public.recovery_invoice_number(ri) || ' was due on ' || to_char(ri.due_at, 'YYYY-MM-DD'),
         ri.id, 'recovery_invoice', ri.due_at
  FROM public.recovery_invoices ri
  WHERE ri.status = 'issued' AND ri.due_at < now()

  UNION ALL

  SELECT 'scheduled_payout_problem', 'high', 'Scheduled Crypto Gift Not Paid',
         spp.network || ', ' || spp.subject || ': ' || spp.problem,
         spp.id, 'scheduled_payout', spp.first_seen_at
  FROM public.scheduled_payout_problems spp
  WHERE spp.first_seen_at < now() - INTERVAL '3 hours';
$$;
