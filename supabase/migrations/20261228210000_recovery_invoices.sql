-- =============================================================================
-- MVP-OPS-06 item 3 / PPA 9.6: invoice a charity for money it must give back
--
-- A refund or lost dispute after the grant opens a hold that comes off later
-- grants (20261210010000). PPA 9.6 lets the Foundation invoice instead when it
-- expects that later grants will not cover the amount within 60 days. The
-- charity then has 30 days to pay.
--
-- What can be invoiced: active holds for gifts whose grant has settled, and
-- dispute fees. Not a hold for an open dispute (it may be won), nor one for a
-- gift the charity has not received yet (it comes off that gift's own grant).
--
-- When: 60 days after the debt arose, or sooner if the gifts now waiting to be
-- granted would not cover everything the charity owes. An admin decides;
-- nothing is invoiced automatically.
--
-- An invoiced hold is 'applied' with invoice_id set, so forwarding runs skip it
-- and the amount is not recovered twice. Voiding the invoice makes it 'active'
-- again. The hold amounts already net off the Platform Fee (PPA 9.5(e),
-- fiat_recovery_amount_cents), so an invoice is simply their sum.
--
-- Payments do not touch the charity's fund ledger: the money goes back to the
-- Foundation, not into the charity's fund.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Invoices
-- -----------------------------------------------------------------------------
CREATE TABLE public.recovery_invoices (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_seq       BIGINT      GENERATED ALWAYS AS IDENTITY UNIQUE,
  charity_id        UUID        NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_cents      BIGINT      NOT NULL CHECK (amount_cents > 0),
  currency          TEXT        NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  line_items        JSONB       NOT NULL,
  status            TEXT        NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'void')),
  issued_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by         UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  due_at            TIMESTAMPTZ NOT NULL,
  emailed_at        TIMESTAMPTZ,
  paid_at           TIMESTAMPTZ,
  payment_reference TEXT,
  voided_at         TIMESTAMPTZ,
  void_reason       TEXT,
  closed_by         UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (status <> 'paid' OR (paid_at IS NOT NULL AND payment_reference IS NOT NULL)),
  CHECK (status <> 'void' OR (voided_at IS NOT NULL AND void_reason IS NOT NULL))
);

CREATE INDEX idx_recovery_invoices_charity ON public.recovery_invoices (charity_id, issued_at DESC);

COMMENT ON TABLE public.recovery_invoices IS
  'Invoices to charities for refunded or disputed gifts already granted to them (PPA 9.6).';
COMMENT ON COLUMN public.recovery_invoices.line_items IS
  'What was invoiced, fixed at issue: [{hold_id, kind, gift_date, amount_cents}]. Names no donor.';

-- Read and changed only through the functions below.
ALTER TABLE public.recovery_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.recovery_invoices FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.recovery_invoices TO service_role;

ALTER TABLE public.disbursement_holds
  ADD COLUMN invoice_id UUID REFERENCES public.recovery_invoices(id) ON DELETE RESTRICT;

CREATE INDEX idx_disbursement_holds_invoice
  ON public.disbursement_holds (invoice_id) WHERE invoice_id IS NOT NULL;

COMMENT ON COLUMN public.disbursement_holds.status IS
  'active: outstanding; applied: netted by netted_grant_id or charged on invoice_id; released: dispute won before netting; credit_due: dispute won after netting; credited: paid back by credited_grant_id.';

CREATE FUNCTION public.recovery_invoice_number(p_invoice public.recovery_invoices)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT 'GPF-R-' || lpad(p_invoice.invoice_seq::TEXT, GREATEST(5, length(p_invoice.invoice_seq::TEXT)), '0');
$$;

-- -----------------------------------------------------------------------------
-- 2. What each charity owes
-- -----------------------------------------------------------------------------
-- Active holds that may be invoiced. owed_since starts the 60 days: a disputed
-- amount is owed once the dispute is lost or settled.
CREATE FUNCTION public.invoiceable_holds()
RETURNS TABLE (
  hold_id      UUID,
  charity_id   UUID,
  amount_cents BIGINT,
  kind         TEXT,
  gift_date    TIMESTAMPTZ,
  owed_since   TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT dh.id,
         public.fiat_charity_account_id(dh.charity_id),
         dh.hold_amount_cents::BIGINT,
         CASE WHEN dh.fee_only THEN 'dispute_fee'
              WHEN dh.refund_id IS NOT NULL THEN 'refund'
              ELSE 'dispute' END,
         fd.created_at,
         GREATEST(dh.created_at, d.resolved_at)
  FROM public.disbursement_holds dh
  LEFT JOIN public.fiat_refunds fr ON fr.id = dh.refund_id
  LEFT JOIN public.fiat_disputes d ON d.id = dh.dispute_id
  JOIN public.fiat_donations fd ON fd.id = COALESCE(fr.donation_id, d.donation_id)
  WHERE dh.status = 'active'
    AND dh.currency = 'USD'
    AND public.fiat_charity_account_id(dh.charity_id) IS NOT NULL
    AND (d.id IS NULL OR d.status IN ('resolved_lost', 'resolved_settled'))
    AND (dh.fee_only OR fd.disbursement_status = 'settled');
$$;

-- One row per charity with something to invoice. Gifts now waiting for a grant
-- cover the debt when a grant of all of them, less the Platform Fee and every
-- hold that is settled, would still reach the minimum grant (PPA 6.4). Amounts
-- in an open dispute may still be won, so they do not bring an invoice forward.
CREATE FUNCTION public.charity_recovery_status()
RETURNS TABLE (
  charity_id           UUID,
  invoiceable_cents    BIGINT,
  outstanding_cents    BIGINT,
  waiting_gifts_cents  BIGINT,
  owed_since           TIMESTAMPTZ,
  recover_by           TIMESTAMPTZ,
  covered_by_gifts     BOOLEAN,
  can_invoice          BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH owed AS (
    SELECT ih.charity_id, SUM(ih.amount_cents)::BIGINT AS invoiceable, MIN(ih.owed_since) AS since
    FROM public.invoiceable_holds() ih
    GROUP BY ih.charity_id
  ),
  figures AS (
    SELECT o.charity_id, o.invoiceable, o.since,
      (SELECT COALESCE(SUM(CASE dh.status WHEN 'active' THEN dh.hold_amount_cents ELSE -dh.hold_amount_cents END), 0)::BIGINT
       FROM public.disbursement_holds dh
       WHERE dh.status IN ('active', 'credit_due')
         AND dh.currency = 'USD'
         AND public.fiat_charity_account_id(dh.charity_id) = o.charity_id
         AND NOT EXISTS (
           SELECT 1 FROM public.fiat_disputes d
           WHERE d.id = dh.dispute_id AND d.status IN ('open', 'under_review'))) AS outstanding,
      (SELECT COALESCE(SUM(public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency)), 0)::BIGINT
       FROM public.fiat_donations fd
       WHERE fd.status = 'completed'
         AND fd.disbursement_status = 'pending'
         AND public.fiat_charity_account_id(fd.charity_id) = o.charity_id
         AND NOT public.fiat_donation_is_granted(fd.id)
         AND NOT public.fiat_refund_in_progress(fd.id)) AS waiting
    FROM owed o
  ),
  judged AS (
    SELECT f.*,
      -- fiat_recovery_amount_cents(x) is x less the Platform Fee.
      public.fiat_recovery_amount_cents(f.waiting) - f.outstanding
        >= (public.get_ppa_6_4_rules_jsonb() ->> 'min_grant_cents')::BIGINT AS covered
    FROM figures f
  )
  SELECT j.charity_id, j.invoiceable, j.outstanding, j.waiting, j.since,
         j.since + INTERVAL '60 days', j.covered,
         NOT j.covered OR j.since + INTERVAL '60 days' <= now()
  FROM judged j;
$$;

REVOKE ALL ON FUNCTION public.recovery_invoice_number(public.recovery_invoices) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.invoiceable_holds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.charity_recovery_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recovery_invoice_number(public.recovery_invoices) TO service_role;
GRANT EXECUTE ON FUNCTION public.invoiceable_holds() TO service_role;
GRANT EXECUTE ON FUNCTION public.charity_recovery_status() TO service_role;

CREATE FUNCTION public.admin_list_charity_recoveries()
RETURNS TABLE (
  charity_id           UUID,
  charity_name         TEXT,
  invoiceable_cents    BIGINT,
  outstanding_cents    BIGINT,
  waiting_gifts_cents  BIGINT,
  owed_since           TIMESTAMPTZ,
  recover_by           TIMESTAMPTZ,
  covered_by_gifts     BOOLEAN,
  can_invoice          BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  RETURN QUERY
  SELECT s.charity_id, COALESCE(p.name::TEXT, 'Charity ' || left(s.charity_id::TEXT, 8)),
         s.invoiceable_cents, s.outstanding_cents, s.waiting_gifts_cents,
         s.owed_since, s.recover_by, s.covered_by_gifts, s.can_invoice
  FROM public.charity_recovery_status() s
  LEFT JOIN public.profiles p ON p.id = s.charity_id
  ORDER BY s.recover_by;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_charity_recoveries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_charity_recoveries() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Issue, pay, void
-- -----------------------------------------------------------------------------
-- Invoices everything the charity can be invoiced for now.
CREATE FUNCTION public.admin_issue_recovery_invoice(p_charity_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_can     BOOLEAN;
  v_ids     UUID[];
  v_total   BIGINT;
  v_items   JSONB;
  v_invoice UUID;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;

  -- Take turns with forwarding runs, which lock the same rows.
  PERFORM 1
  FROM public.disbursement_holds dh
  WHERE dh.status = 'active' AND public.fiat_charity_account_id(dh.charity_id) = p_charity_id
  FOR UPDATE;

  SELECT s.can_invoice INTO v_can
  FROM public.charity_recovery_status() s
  WHERE s.charity_id = p_charity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This charity owes nothing that can be invoiced';
  END IF;
  IF NOT v_can THEN
    RAISE EXCEPTION 'Gifts waiting to be granted will cover this amount within 60 days, so it comes off the next grant (PPA 9.6)';
  END IF;

  SELECT array_agg(ih.hold_id), SUM(ih.amount_cents)::BIGINT,
         jsonb_agg(jsonb_build_object('hold_id', ih.hold_id, 'kind', ih.kind,
           'gift_date', ih.gift_date, 'amount_cents', ih.amount_cents) ORDER BY ih.gift_date, ih.hold_id)
  INTO v_ids, v_total, v_items
  FROM public.invoiceable_holds() ih
  WHERE ih.charity_id = p_charity_id;

  INSERT INTO public.recovery_invoices (charity_id, amount_cents, line_items, issued_by, due_at)
  VALUES (p_charity_id, v_total, v_items, (SELECT auth.uid()), now() + INTERVAL '30 days')
  RETURNING id INTO v_invoice;

  UPDATE public.disbursement_holds
  SET status = 'applied', applied_at = now(), invoice_id = v_invoice
  WHERE id = ANY(v_ids);

  RETURN v_invoice;
END;
$$;

-- p_status 'paid' needs the bank reference in p_detail, 'void' the reason.
CREATE FUNCTION public.admin_close_recovery_invoice(
  p_invoice_id UUID,
  p_status     TEXT,
  p_detail     TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_current TEXT;
  v_detail  TEXT := NULLIF(btrim(p_detail), '');
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('paid', 'void') THEN
    RAISE EXCEPTION 'Unsupported invoice status %', p_status;
  END IF;
  IF v_detail IS NULL THEN
    RAISE EXCEPTION 'A payment reference or a reason is required';
  END IF;

  SELECT ri.status INTO v_current
  FROM public.recovery_invoices ri
  WHERE ri.id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;
  IF v_current <> 'issued' THEN
    RAISE EXCEPTION 'This invoice is already %', v_current;
  END IF;

  IF p_status = 'paid' THEN
    UPDATE public.recovery_invoices
    SET status = 'paid', paid_at = now(), payment_reference = v_detail, closed_by = (SELECT auth.uid())
    WHERE id = p_invoice_id;
    RETURN;
  END IF;

  UPDATE public.recovery_invoices
  SET status = 'void', voided_at = now(), void_reason = v_detail, closed_by = (SELECT auth.uid())
  WHERE id = p_invoice_id;

  -- Owed again, from the next grant or a new invoice.
  UPDATE public.disbursement_holds
  SET status = 'active', applied_at = NULL, invoice_id = NULL
  WHERE invoice_id = p_invoice_id AND status = 'applied';
END;
$$;

-- For admins (every charity when p_charity_id is null) and the charity itself.
CREATE FUNCTION public.list_recovery_invoices(p_charity_id UUID DEFAULT NULL)
RETURNS TABLE (
  id                UUID,
  invoice_number    TEXT,
  charity_id        UUID,
  charity_name      TEXT,
  amount_cents      BIGINT,
  line_items        JSONB,
  status            TEXT,
  issued_at         TIMESTAMPTZ,
  due_at            TIMESTAMPTZ,
  emailed_at        TIMESTAMPTZ,
  paid_at           TIMESTAMPTZ,
  payment_reference TEXT,
  voided_at         TIMESTAMPTZ,
  void_reason       TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin_user() AND NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_charity_id AND p.user_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  RETURN QUERY
  SELECT ri.id, public.recovery_invoice_number(ri), ri.charity_id,
         COALESCE(p.name::TEXT, 'Charity ' || left(ri.charity_id::TEXT, 8)),
         ri.amount_cents, ri.line_items, ri.status, ri.issued_at, ri.due_at, ri.emailed_at,
         ri.paid_at, ri.payment_reference, ri.voided_at, ri.void_reason
  FROM public.recovery_invoices ri
  LEFT JOIN public.profiles p ON p.id = ri.charity_id
  WHERE p_charity_id IS NULL OR ri.charity_id = p_charity_id
  ORDER BY ri.issued_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_issue_recovery_invoice(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_close_recovery_invoice(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_recovery_invoices(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_issue_recovery_invoice(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_close_recovery_invoice(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_recovery_invoices(UUID) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Admin alerts: fiat_payment_alerts of 20261223060200 plus the last two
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
  WHERE ri.status = 'issued' AND ri.due_at < now();
$$;
