-- =============================================================================
-- Scheduled crypto gifts: start the monthly payments
--
-- The contract pays a month only when someone asks it to. The
-- scheduled-gift-payouts function asks, every hour, for each gift that is due.
-- The contract sends the money straight to the charity and the platform fee to
-- the treasury; the function never holds any of it. It does nothing until its
-- SCHEDULED_GIFT_PAYOUT_KEY secret is set.
--
-- Payments themselves are recorded on the blockchain. This table only holds
-- what is wrong now, so that administrators are told.
-- =============================================================================

CREATE TABLE public.scheduled_payout_problems (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  network       TEXT NOT NULL,
  subject       TEXT NOT NULL,
  problem       TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (network, subject)
);

COMMENT ON TABLE public.scheduled_payout_problems IS
  'Scheduled crypto gift payments that the last hourly run could not make';

ALTER TABLE public.scheduled_payout_problems ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_payout_problems FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_payout_problems TO service_role;

-- One run at a time per network: two runs would send different payments with the
-- same transaction number from the one payout wallet.
CREATE TABLE public.scheduled_payout_runs (
  network    TEXT PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.scheduled_payout_runs IS
  'Scheduled crypto gift payout runs in progress, one per network';

ALTER TABLE public.scheduled_payout_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scheduled_payout_runs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_payout_runs TO service_role;

-- Returns false while another run is paying on the network. A run that died is
-- replaced after 15 minutes; an edge function cannot live that long.
CREATE FUNCTION public.start_scheduled_payout_run(p_network TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH started AS (
    INSERT INTO public.scheduled_payout_runs AS spr (network)
    VALUES (p_network)
    ON CONFLICT (network) DO UPDATE SET started_at = now()
      WHERE spr.started_at < now() - INTERVAL '15 minutes'
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM started);
$$;

REVOKE ALL ON FUNCTION public.start_scheduled_payout_run(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_scheduled_payout_run(TEXT) TO service_role;

-- Ends a network's run: replaces its problems with those just found. A problem
-- that goes on keeps the time it was first seen.
CREATE FUNCTION public.finish_scheduled_payout_run(p_network TEXT, p_problems JSONB)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.scheduled_payout_problems spp
  WHERE spp.network = p_network
    AND spp.subject NOT IN (
      SELECT found.item ->> 'subject' FROM jsonb_array_elements(p_problems) AS found(item));

  INSERT INTO public.scheduled_payout_problems (network, subject, problem)
  SELECT p_network, found.item ->> 'subject', found.item ->> 'problem'
  FROM jsonb_array_elements(p_problems) AS found(item)
  ON CONFLICT (network, subject) DO UPDATE SET problem = EXCLUDED.problem;

  DELETE FROM public.scheduled_payout_runs spr WHERE spr.network = p_network;
$$;

REVOKE ALL ON FUNCTION public.finish_scheduled_payout_run(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_scheduled_payout_run(TEXT, JSONB) TO service_role;

-- -----------------------------------------------------------------------------
-- Admin alerts: fiat_payment_alerts of 20261228210000 plus the last query. A
-- problem must last three hours, so one bad connection raises no alert.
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

  SELECT 'scheduled_payout_problem', 'high', 'Scheduled Crypto Gift Not Paid',
         spp.network || ', ' || spp.subject || ': ' || spp.problem,
         spp.id, 'scheduled_payout', spp.first_seen_at
  FROM public.scheduled_payout_problems spp
  WHERE spp.first_seen_at < now() - INTERVAL '3 hours';
$$;

-- -----------------------------------------------------------------------------
-- Hourly run, called like the other scheduled functions: secrets come from the
-- vault, and without them nothing is sent.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.invoke_scheduled_gift_payouts()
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
    url     := v_functions_url || '/scheduled-gift-payouts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_scheduled_gift_payouts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_scheduled_gift_payouts() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'scheduled-gift-payouts-hourly', '50 * * * *',
      'SELECT public.invoke_scheduled_gift_payouts()'
    );
  END IF;
END;
$$;
