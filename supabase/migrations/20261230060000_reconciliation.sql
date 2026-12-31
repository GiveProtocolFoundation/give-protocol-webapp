-- =============================================================================
-- Reconciliation of card gifts (MVP-OPS-04, foundation-ops#42)
--
-- Compares, for one month: what Helcim says it charged and refunded, what we
-- recorded, what reached the bank, and what was granted to charities.
--
--   processor_transactions  payments and refunds as Helcim lists them, read
--                           once a day by the function processor-transactions
--   processor_deposits      bank deposits, one for each Helcim batch. Helcim's
--                           interface does not give deposits or fees, so an
--                           admin copies them from its Bank Deposits page.
--
-- Months are in UTC. The bank receives a batch in one deposit, so a batch is
-- never split: it counts in full in the month of its last transaction. Payments
-- and gifts count in their own month.
-- =============================================================================

CREATE TABLE public.processor_transactions (
  processor      TEXT NOT NULL CHECK (processor IN ('helcim', 'paypal')),
  transaction_id TEXT NOT NULL,
  batch_id       TEXT,
  -- 'other' is an approved transaction of a kind we do not expect
  kind           TEXT NOT NULL CHECK (kind IN ('payment', 'refund', 'other')),
  amount_cents   BIGINT NOT NULL CHECK (amount_cents > 0),
  currency       TEXT NOT NULL,
  invoice_number TEXT,
  occurred_at    TIMESTAMPTZ NOT NULL,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (processor, transaction_id)
);
CREATE INDEX processor_transactions_batch_idx ON public.processor_transactions (processor, batch_id);
CREATE INDEX processor_transactions_time_idx ON public.processor_transactions (occurred_at);

CREATE TABLE public.processor_syncs (
  processor     TEXT PRIMARY KEY CHECK (processor IN ('helcim', 'paypal')),
  -- Between these two moments every transaction has been read
  covered_from  TIMESTAMPTZ NOT NULL,
  covered_until TIMESTAMPTZ NOT NULL,
  last_error    TEXT
);
INSERT INTO public.processor_syncs (processor, covered_from, covered_until)
VALUES ('helcim', '2026-12-29T00:00:00Z', '2026-12-29T00:00:00Z');

CREATE TABLE public.processor_deposits (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  processor      TEXT NOT NULL CHECK (processor IN ('helcim', 'paypal')),
  batch_id       TEXT NOT NULL CHECK (btrim(batch_id) <> ''),
  deposited_on   DATE NOT NULL,
  -- Payments less refunds. Negative when a batch holds more refunds.
  gross_cents    BIGINT NOT NULL,
  fee_cents      BIGINT NOT NULL CHECK (fee_cents >= 0),
  net_cents      BIGINT NOT NULL GENERATED ALWAYS AS (gross_cents - fee_cents) STORED,
  bank_reference TEXT NOT NULL CHECK (btrim(bank_reference) <> ''),
  recorded_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A wrong entry is voided and entered again, never changed
  voided_at      TIMESTAMPTZ,
  voided_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX processor_deposits_batch_key
  ON public.processor_deposits (processor, batch_id) WHERE voided_at IS NULL;

ALTER TABLE public.processor_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processor_syncs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processor_deposits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.processor_transactions, public.processor_syncs, public.processor_deposits
  FROM anon, authenticated;
GRANT ALL ON public.processor_transactions, public.processor_syncs, public.processor_deposits
  TO service_role;

-- -----------------------------------------------------------------------------
-- Saves one complete reading. Helcim gives times in Mountain Time.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.record_processor_transactions(
  p_processor TEXT, p_transactions JSONB, p_covered_until TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.processor_transactions AS pt (
    processor, transaction_id, batch_id, kind, amount_cents, currency,
    invoice_number, occurred_at)
  SELECT p_processor, t.transaction_id, t.batch_id, t.kind, t.amount_cents,
         t.currency, t.invoice_number, t.local_time AT TIME ZONE 'America/Denver'
  FROM jsonb_to_recordset(p_transactions) AS t(
    transaction_id TEXT, batch_id TEXT, kind TEXT, amount_cents BIGINT,
    currency TEXT, invoice_number TEXT, local_time TIMESTAMP)
  ON CONFLICT (processor, transaction_id) DO UPDATE
    SET batch_id = COALESCE(EXCLUDED.batch_id, pt.batch_id),
        kind = EXCLUDED.kind,
        amount_cents = EXCLUDED.amount_cents,
        currency = EXCLUDED.currency,
        invoice_number = EXCLUDED.invoice_number,
        occurred_at = EXCLUDED.occurred_at;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.processor_syncs ps
  SET covered_until = GREATEST(ps.covered_until, p_covered_until), last_error = NULL
  WHERE ps.processor = p_processor;
  RETURN v_count;
END;
$$;

-- -----------------------------------------------------------------------------
-- Deposits
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.admin_record_processor_deposit(
  p_batch_id TEXT, p_deposited_on DATE, p_gross_cents BIGINT, p_fee_cents BIGINT,
  p_bank_reference TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;
  INSERT INTO public.processor_deposits (
    processor, batch_id, deposited_on, gross_cents, fee_cents, bank_reference, recorded_by)
  VALUES ('helcim', btrim(p_batch_id), p_deposited_on, p_gross_cents, p_fee_cents,
          btrim(p_bank_reference), (SELECT auth.uid()))
  RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'A deposit for batch % is already recorded', btrim(p_batch_id);
END;
$$;

CREATE FUNCTION public.admin_void_processor_deposit(p_deposit_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;
  UPDATE public.processor_deposits
  SET voided_at = now(), voided_by = (SELECT auth.uid())
  WHERE id = p_deposit_id AND voided_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- Everything that does not agree in a period. One row for each difference:
-- expected_cents is what the other side says, found_cents what this side has.
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.reconciliation_differences(p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (code TEXT, reference TEXT, occurred_at TIMESTAMPTZ,
               expected_cents BIGINT, found_cents BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH covered AS (
    -- The newest hour is left out: a gift may still be on its way to us.
    SELECT ps.covered_from, ps.covered_until - INTERVAL '1 hour' AS until
    FROM public.processor_syncs ps WHERE ps.processor = 'helcim'
  ), charged AS (
    SELECT pt.* FROM public.processor_transactions pt, covered c
    WHERE pt.processor = 'helcim' AND pt.occurred_at >= p_from AND pt.occurred_at < p_to
      AND pt.occurred_at < c.until
  ), batches AS (
    SELECT pt.batch_id, max(pt.occurred_at) AS last_at,
           SUM(CASE pt.kind WHEN 'payment' THEN pt.amount_cents
                            WHEN 'refund' THEN -pt.amount_cents ELSE 0 END)::BIGINT AS gross_cents
    FROM public.processor_transactions pt
    WHERE pt.processor = 'helcim' AND pt.batch_id IS NOT NULL
    GROUP BY pt.batch_id
  ), grants AS (
    SELECT g.*, (SELECT COALESCE(SUM(l.amount_cents), 0)::BIGINT
                 FROM public.fiat_forwarding_grant_donations l
                 WHERE l.grant_id = g.id AND l.is_active) AS linked_cents
    FROM public.fiat_forwarding_grants g
    WHERE g.status IN ('sent', 'settled') AND g.sent_at >= p_from AND g.sent_at < p_to
  )
  -- Helcim against our records
  SELECT CASE WHEN fd.id IS NULL THEN 'gift_missing' ELSE 'gift_amount' END,
         c.transaction_id, c.occurred_at, c.amount_cents, fd.amount_cents::BIGINT
  FROM charged c
  LEFT JOIN public.fiat_donations fd
    ON fd.processor = 'helcim' AND fd.transaction_id = c.transaction_id
  WHERE c.kind = 'payment'
    AND (fd.id IS NULL OR fd.amount_cents <> c.amount_cents OR upper(fd.currency) <> upper(c.currency))

  UNION ALL
  SELECT 'payment_missing', COALESCE(fd.transaction_id, fd.id::TEXT), fd.created_at,
         fd.amount_cents::BIGINT, NULL
  FROM public.fiat_donations fd, covered c
  WHERE fd.processor = 'helcim' AND fd.created_at >= p_from AND fd.created_at < p_to
    AND fd.created_at >= c.covered_from AND fd.created_at < c.until
    AND NOT EXISTS (
      SELECT 1 FROM public.processor_transactions pt
      WHERE pt.processor = 'helcim' AND pt.kind = 'payment' AND pt.transaction_id = fd.transaction_id)

  UNION ALL
  SELECT CASE WHEN fr.id IS NULL THEN 'refund_missing' ELSE 'refund_amount' END,
         c.transaction_id, c.occurred_at, c.amount_cents, fr.amount_cents::BIGINT
  FROM charged c
  LEFT JOIN public.fiat_refunds fr
    ON fr.processor = 'helcim' AND fr.status = 'completed' AND fr.processor_refund_id = c.transaction_id
  WHERE c.kind = 'refund' AND (fr.id IS NULL OR fr.amount_cents <> c.amount_cents)

  UNION ALL
  SELECT 'refund_not_at_processor', COALESCE(fr.processor_refund_id, fr.id::TEXT),
         fr.refunded_at, fr.amount_cents::BIGINT, NULL
  FROM public.fiat_refunds fr, covered c
  WHERE fr.processor = 'helcim' AND fr.status = 'completed'
    AND fr.refunded_at >= p_from AND fr.refunded_at < p_to
    AND fr.refunded_at >= c.covered_from AND fr.refunded_at < c.until
    AND NOT EXISTS (
      SELECT 1 FROM public.processor_transactions pt
      WHERE pt.processor = 'helcim' AND pt.kind = 'refund' AND pt.transaction_id = fr.processor_refund_id)

  UNION ALL
  SELECT 'unknown_transaction', c.transaction_id, c.occurred_at, c.amount_cents, NULL
  FROM charged c WHERE c.kind = 'other'

  -- Helcim against the bank. A deposit takes up to 3 business days.
  UNION ALL
  SELECT CASE WHEN pd.id IS NULL THEN 'deposit_missing' ELSE 'deposit_amount' END,
         b.batch_id, b.last_at, b.gross_cents, pd.gross_cents
  FROM batches b
  LEFT JOIN public.processor_deposits pd
    ON pd.processor = 'helcim' AND pd.batch_id = b.batch_id AND pd.voided_at IS NULL
  WHERE b.last_at >= p_from AND b.last_at < p_to
    AND ((pd.id IS NULL AND b.gross_cents <> 0 AND b.last_at < now() - INTERVAL '6 days')
      OR pd.gross_cents <> b.gross_cents)

  UNION ALL
  SELECT 'deposit_unknown', pd.batch_id, pd.deposited_on::TIMESTAMP AT TIME ZONE 'UTC',
         NULL, pd.gross_cents
  FROM public.processor_deposits pd
  WHERE pd.processor = 'helcim' AND pd.voided_at IS NULL
    AND pd.deposited_on >= (p_from AT TIME ZONE 'UTC')::DATE
    AND pd.deposited_on < (p_to AT TIME ZONE 'UTC')::DATE
    AND NOT EXISTS (SELECT 1 FROM batches b WHERE b.batch_id = pd.batch_id)

  -- Grants against the gifts and the ledger
  UNION ALL
  SELECT 'grant_gifts', COALESCE(g.payment_reference, g.id::TEXT), g.sent_at,
         g.linked_cents, g.cleared_contributions_cents
  FROM grants g WHERE g.linked_cents <> g.cleared_contributions_cents

  UNION ALL
  SELECT 'grant_net', COALESCE(g.payment_reference, g.id::TEXT), g.sent_at,
         g.cleared_contributions_cents - g.fees_cents - g.dispute_holds_cents + g.hold_credits_cents,
         g.net_grant_cents
  FROM grants g
  WHERE g.net_grant_cents
    <> g.cleared_contributions_cents - g.fees_cents - g.dispute_holds_cents + g.hold_credits_cents

  UNION ALL
  SELECT 'grant_ledger', COALESCE(g.payment_reference, g.id::TEXT), g.sent_at,
         g.net_grant_cents, le.amount_cents
  FROM grants g
  LEFT JOIN public.charity_fiat_ledger_entries le
    ON le.forwarding_grant_id = g.id AND le.entry_type = 'grant'
  WHERE g.status = 'settled' AND le.amount_cents IS DISTINCT FROM g.net_grant_cents

  UNION ALL
  SELECT 'ledger_grant_unknown', COALESCE(le.external_reference, le.id::TEXT), le.occurred_at,
         NULL, le.amount_cents
  FROM public.charity_fiat_ledger_entries le
  WHERE le.entry_type = 'grant' AND le.forwarding_grant_id IS NULL
    AND le.occurred_at >= p_from AND le.occurred_at < p_to

  UNION ALL
  SELECT 'ledger_gift', COALESCE(fd.transaction_id, fd.id::TEXT), g.sent_at,
         l.amount_cents, le.amount_cents
  FROM grants g
  JOIN public.fiat_forwarding_grant_donations l ON l.grant_id = g.id AND l.is_active
  JOIN public.fiat_donations fd ON fd.id = l.donation_id
  LEFT JOIN public.charity_fiat_ledger_entries le
    ON le.donation_id = fd.id AND le.entry_type = 'contribution'
  WHERE le.amount_cents IS DISTINCT FROM l.amount_cents;
$$;

-- -----------------------------------------------------------------------------
-- The page for one month, such as '2027-01'
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.admin_get_reconciliation(p_month TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_from TIMESTAMPTZ;
  v_to   TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Access denied: admin role required';
  END IF;
  IF p_month IS NULL OR p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Month must look like 2027-01';
  END IF;
  v_from := (p_month || '-01')::TIMESTAMP AT TIME ZONE 'UTC';
  v_to := ((p_month || '-01')::TIMESTAMP + INTERVAL '1 month') AT TIME ZONE 'UTC';

  RETURN jsonb_build_object(
    'sync', (
      SELECT jsonb_build_object('covered_from', ps.covered_from,
        'covered_until', ps.covered_until, 'last_error', ps.last_error)
      FROM public.processor_syncs ps WHERE ps.processor = 'helcim'),
    'totals', (
      SELECT jsonb_build_object(
        'charged_cents', COALESCE(SUM(pt.amount_cents) FILTER (WHERE pt.kind = 'payment'), 0),
        'refunded_cents', COALESCE(SUM(pt.amount_cents) FILTER (WHERE pt.kind = 'refund'), 0))
      FROM public.processor_transactions pt
      WHERE pt.processor = 'helcim' AND pt.occurred_at >= v_from AND pt.occurred_at < v_to),
    'differences', (
      SELECT COALESCE(jsonb_agg(to_jsonb(d) ORDER BY d.occurred_at, d.code, d.reference), '[]')
      FROM public.reconciliation_differences(v_from, v_to) d),
    'batches', (
      SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.last_at), '[]')
      FROM (
        SELECT pt.batch_id, max(pt.occurred_at) AS last_at, count(*) AS transaction_count,
               SUM(CASE pt.kind WHEN 'payment' THEN pt.amount_cents
                                WHEN 'refund' THEN -pt.amount_cents ELSE 0 END)::BIGINT AS gross_cents,
               pd.id AS deposit_id, pd.deposited_on, pd.gross_cents AS deposit_gross_cents,
               pd.fee_cents, pd.net_cents, pd.bank_reference
        FROM public.processor_transactions pt
        LEFT JOIN public.processor_deposits pd
          ON pd.processor = pt.processor AND pd.batch_id = pt.batch_id AND pd.voided_at IS NULL
        WHERE pt.processor = 'helcim' AND pt.batch_id IS NOT NULL
        GROUP BY pt.batch_id, pd.id
        HAVING max(pt.occurred_at) >= v_from AND max(pt.occurred_at) < v_to) b),
    -- By charity, card and PayPal gifts together, in US dollars
    'charities', (
      SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.charity_name, s.charity_id), '[]')
      FROM (
        SELECT m.charity_id,
               COALESCE(max(p.name::TEXT), max(cp.name), 'Charity ' || left(m.charity_id::TEXT, 8)) AS charity_name,
               SUM(m.received)::BIGINT AS received_cents,
               SUM(m.refunded)::BIGINT AS refunded_cents,
               SUM(m.disputed)::BIGINT AS disputed_cents,
               SUM(m.fees)::BIGINT AS fees_cents,
               SUM(m.granted)::BIGINT AS granted_cents
        FROM (
          SELECT COALESCE(public.fiat_charity_account_id(fd.charity_id), fd.charity_id) AS charity_id,
                 public.fiat_usd_cents(fd.amount_cents, fd.currency, fd.settled_gross_minor, fd.settlement_currency) AS received,
                 0 AS refunded, 0 AS disputed, 0 AS fees, 0 AS granted
          FROM public.fiat_donations fd
          WHERE fd.charity_id IS NOT NULL AND fd.created_at >= v_from AND fd.created_at < v_to
          UNION ALL
          SELECT COALESCE(public.fiat_charity_account_id(fd.charity_id), fd.charity_id),
                 0, public.fiat_usd_share_cents(fd.id, fr.amount_cents), 0, 0, 0
          FROM public.fiat_refunds fr JOIN public.fiat_donations fd ON fd.id = fr.donation_id
          WHERE fd.charity_id IS NOT NULL AND fr.status = 'completed'
            AND fr.refunded_at >= v_from AND fr.refunded_at < v_to
          UNION ALL
          SELECT COALESCE(public.fiat_charity_account_id(fd.charity_id), fd.charity_id),
                 0, 0, public.fiat_usd_share_cents(fd.id, x.amount_cents) + x.dispute_fee_cents, 0, 0
          FROM public.fiat_disputes x JOIN public.fiat_donations fd ON fd.id = x.donation_id
          WHERE fd.charity_id IS NOT NULL AND x.status <> 'resolved_won'
            AND x.opened_at >= v_from AND x.opened_at < v_to
          UNION ALL
          SELECT g.charity_id, 0, 0, 0, g.fees_cents, g.net_grant_cents
          FROM public.fiat_forwarding_grants g
          WHERE g.status IN ('sent', 'settled') AND g.sent_at >= v_from AND g.sent_at < v_to
        ) m
        LEFT JOIN public.profiles p ON p.id = m.charity_id
        LEFT JOIN public.charity_profiles cp ON cp.id = m.charity_id
        GROUP BY m.charity_id) s));
END;
$$;

-- -----------------------------------------------------------------------------
-- Read Helcim once a day, called like the other scheduled functions
-- -----------------------------------------------------------------------------
CREATE FUNCTION public.invoke_processor_transactions()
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
    url     := v_functions_url || '/processor-transactions',
    headers := jsonb_build_object(
      'Content-Type', 'application/json', 'x-cron-secret', v_cron_secret),
    body    := '{}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_processor_transactions(TEXT, JSONB, TIMESTAMPTZ),
  public.reconciliation_differences(TIMESTAMPTZ, TIMESTAMPTZ),
  public.invoke_processor_transactions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_processor_transactions(TEXT, JSONB, TIMESTAMPTZ),
  public.reconciliation_differences(TIMESTAMPTZ, TIMESTAMPTZ),
  public.invoke_processor_transactions() TO service_role;
REVOKE ALL ON FUNCTION public.admin_record_processor_deposit(TEXT, DATE, BIGINT, BIGINT, TEXT),
  public.admin_void_processor_deposit(UUID),
  public.admin_get_reconciliation(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_processor_deposit(TEXT, DATE, BIGINT, BIGINT, TEXT),
  public.admin_void_processor_deposit(UUID),
  public.admin_get_reconciliation(TEXT) TO authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'processor-transactions', '20 9 * * *',
      'SELECT public.invoke_processor_transactions()'
    );
  END IF;
END;
$$;
