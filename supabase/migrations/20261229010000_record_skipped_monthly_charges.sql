-- Record monthly gift charges that billing passed over, and alert admins.
-- Before, a charge more than seven days late left no trace. [no-MVP]

CREATE OR REPLACE FUNCTION public.claim_monthly_charges(p_limit INTEGER DEFAULT 20)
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

    -- More than a week late is not charged, but it is written down so an admin
    -- sees it. next_charge_at has jumped past now, so this one row stands for
    -- the first missed month and any after it.
    IF v_subscription.next_charge_at < now() - INTERVAL '7 days' THEN
      INSERT INTO public.fiat_subscription_charges (
        subscription_id, period, state, attempts, first_failed_at, last_error
      ) VALUES (
        v_subscription.id,
        to_char(v_subscription.next_charge_at AT TIME ZONE 'UTC', 'YYYY-MM'),
        'failed', 0, now(), 'skipped_billing_gap'
      )
      ON CONFLICT (subscription_id, period) DO NOTHING;
      CONTINUE;
    END IF;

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

  -- PayPal refused or could not finish a refund, and nothing replaced it.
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
         'Checkout ' || cs.id || ' (PayPal order ' || COALESCE(cs.paypal_order_id, 'unknown')
           || ') is still ' || cs.state,
         cs.id, 'checkout_session', cs.created_at
  FROM public.checkout_sessions cs
  WHERE cs.provider = 'paypal'
    AND ((cs.state IN ('capturing', 'captured') AND cs.created_at < now() - INTERVAL '1 day')
      OR (cs.state = 'pending' AND cs.created_at < now() - INTERVAL '10 days'))

  UNION ALL

  SELECT 'paypal_event_failed', 'high', 'PayPal Event Not Applied',
         e.event_type || ' event ' || e.event_id || ' was not applied after ' || e.attempts || ' attempts',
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

  -- Billing did not run in time, so the month was never charged. Shown for
  -- 30 days.
  SELECT 'monthly_charge_skipped', 'high', 'Monthly Gift Not Charged',
         'Gift ' || fc.subscription_id || ' was not charged from ' || fc.period,
         fc.id, 'fiat_subscription_charge', fc.created_at
  FROM public.fiat_subscription_charges fc
  WHERE fc.last_error = 'skipped_billing_gap'
    AND fc.created_at > now() - INTERVAL '30 days';
$$;
