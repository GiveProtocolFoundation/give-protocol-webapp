-- =============================================================================
-- PayPal migration, PR 1.1 (A): payment processor identity and settlement
--
-- fiat_donations.processor names the processor that took the payment. Refunds,
-- disputes and admin labels read it instead of guessing from payment_method.
-- It defaults to 'helcim' only so that the deployed helcim-validate, which does
-- not send it, keeps working; the default is dropped when Helcim is removed.
--
-- amount_cents and currency keep the gift as the donor was charged, in the
-- minor units of that currency (a yen has none). The settlement columns hold
-- what the processor converted it to, normally USD.
-- =============================================================================

ALTER TABLE public.fiat_donations
  ADD COLUMN IF NOT EXISTS processor            TEXT NOT NULL DEFAULT 'helcim',
  ADD COLUMN IF NOT EXISTS processor_order_id   TEXT,
  ADD COLUMN IF NOT EXISTS checkout_session_id  UUID
    REFERENCES public.checkout_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS funding_source       TEXT,
  ADD COLUMN IF NOT EXISTS settlement_currency  TEXT,
  ADD COLUMN IF NOT EXISTS settled_gross_minor  BIGINT,
  ADD COLUMN IF NOT EXISTS processor_fee_minor  BIGINT,
  ADD COLUMN IF NOT EXISTS net_minor            BIGINT,
  ADD COLUMN IF NOT EXISTS exchange_rate        NUMERIC;

UPDATE public.fiat_donations
SET processor = 'paypal'
WHERE payment_method = 'paypal' AND processor <> 'paypal';

ALTER TABLE public.fiat_donations
  ADD CONSTRAINT fiat_donations_processor_check
    CHECK (processor IN ('helcim', 'paypal')),
  ADD CONSTRAINT fiat_donations_funding_source_check
    CHECK (funding_source IN ('card', 'google_pay', 'apple_pay', 'paypal', 'venmo')),
  ADD CONSTRAINT fiat_donations_settlement_check
    CHECK (
      (settled_gross_minor IS NULL OR (settled_gross_minor > 0 AND settlement_currency IS NOT NULL))
      AND (processor_fee_minor IS NULL OR processor_fee_minor >= 0)
      AND (exchange_rate IS NULL OR exchange_rate > 0)
    );

-- One gift per payment, however many times the browser and webhook report it.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiat_donations_processor_transaction
  ON public.fiat_donations (processor, transaction_id)
  WHERE transaction_id IS NOT NULL AND transaction_id <> '';

CREATE INDEX IF NOT EXISTS idx_fiat_donations_checkout_session
  ON public.fiat_donations (checkout_session_id)
  WHERE checkout_session_id IS NOT NULL;

COMMENT ON COLUMN public.fiat_donations.amount_cents IS
  'Amount charged to the donor, in minor units of currency (cents; whole yen for JPY).';
COMMENT ON COLUMN public.fiat_donations.processor IS
  'Processor that took the payment. Drives refunds, disputes and admin labels.';
COMMENT ON COLUMN public.fiat_donations.settled_gross_minor IS
  'Charged amount after conversion, before the processor fee, in minor units of settlement_currency.';
COMMENT ON COLUMN public.fiat_donations.net_minor IS
  'settled_gross_minor less processor_fee_minor, in minor units of settlement_currency.';

-- Gift records are written only by server functions using the service role.
-- No app code inserts them from the browser.
DROP POLICY IF EXISTS "Users can insert own fiat donations" ON public.fiat_donations;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.fiat_donations FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- USD value of a gift, in cents. NULL when it was charged in another currency
-- and no USD settlement is recorded: such a gift must never be counted as USD.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fiat_usd_cents(
  p_amount_minor        NUMERIC,
  p_currency            TEXT,
  p_settled_gross_minor BIGINT,
  p_settlement_currency TEXT
)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN upper(p_settlement_currency) = 'USD' AND p_settled_gross_minor IS NOT NULL
      THEN p_settled_gross_minor::NUMERIC
    WHEN upper(p_currency) = 'USD' THEN p_amount_minor
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public.fiat_usd_cents(NUMERIC, TEXT, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fiat_usd_cents(NUMERIC, TEXT, BIGINT, TEXT) TO service_role;
