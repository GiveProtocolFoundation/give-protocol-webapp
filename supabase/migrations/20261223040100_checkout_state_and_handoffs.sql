-- =============================================================================
-- PayPal migration, PR 1.1 (B): checkout state written before the charge
--
-- The session holds the gift, donor and consent before any money moves, so the
-- server never has to trust the browser for them afterwards. checkout_handoffs
-- carries a signed-in donor from the phone apps to the web checkout.
-- =============================================================================

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS state            TEXT NOT NULL DEFAULT 'created',
  ADD COLUMN IF NOT EXISTS gift_minor       BIGINT,
  ADD COLUMN IF NOT EXISTS fee_cover_minor  BIGINT,
  ADD COLUMN IF NOT EXISTS total_minor      BIGINT,
  ADD COLUMN IF NOT EXISTS cover_fees       BOOLEAN,
  ADD COLUMN IF NOT EXISTS giving_type      TEXT,
  ADD COLUMN IF NOT EXISTS donor_id         UUID,
  ADD COLUMN IF NOT EXISTS donor_email      TEXT,
  ADD COLUMN IF NOT EXISTS donor_name       TEXT,
  ADD COLUMN IF NOT EXISTS donor_address    JSONB,
  ADD COLUMN IF NOT EXISTS consent_version  TEXT,
  ADD COLUMN IF NOT EXISTS consent_locale   TEXT,
  ADD COLUMN IF NOT EXISTS consented_at     TIMESTAMPTZ;

ALTER TABLE public.checkout_sessions
  ADD CONSTRAINT checkout_sessions_state_check
    CHECK (state IN ('created', 'approved', 'capturing', 'captured', 'recorded', 'pending', 'failed')),
  ADD CONSTRAINT checkout_sessions_giving_type_check
    CHECK (giving_type IN ('direct', 'cef', 'cif')),
  ADD CONSTRAINT checkout_sessions_amounts_check
    CHECK (
      (gift_minor IS NULL OR gift_minor > 0)
      AND (fee_cover_minor IS NULL OR fee_cover_minor >= 0)
      AND (total_minor IS NULL OR total_minor = gift_minor + COALESCE(fee_cover_minor, 0))
    );

-- One session per PayPal order; replaces the plain index on the same column.
CREATE UNIQUE INDEX IF NOT EXISTS uq_checkout_sessions_paypal_order
  ON public.checkout_sessions (paypal_order_id)
  WHERE paypal_order_id IS NOT NULL;
DROP INDEX IF EXISTS public.checkout_sessions_paypal_order_id_idx;

COMMENT ON COLUMN public.checkout_sessions.state IS
  'created -> approved -> capturing -> captured -> recorded, or pending / failed.';
COMMENT ON COLUMN public.checkout_sessions.donor_id IS
  'profiles.id taken from the verified sign-in token, never from the request body. NULL for guests.';

CREATE TABLE IF NOT EXISTS public.checkout_handoffs (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash       TEXT        NOT NULL UNIQUE,
  platform         TEXT        NOT NULL
    CONSTRAINT checkout_handoffs_platform_check CHECK (platform IN ('android', 'ios')),
  donor_id         UUID,
  giving_type      TEXT        NOT NULL
    CONSTRAINT checkout_handoffs_giving_type_check CHECK (giving_type IN ('direct', 'cef', 'cif')),
  charity_id       UUID,
  cause_id         UUID,
  fund_id          UUID,
  gift_minor       BIGINT
    CONSTRAINT checkout_handoffs_gift_check CHECK (gift_minor > 0),
  currency         TEXT,
  cover_fees       BOOLEAN,
  consent_version  TEXT,
  consent_locale   TEXT,
  consented_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '10 minutes'),
  redeemed_at      TIMESTAMPTZ,
  -- The iOS app must not choose the amount; the donor enters it on the website.
  CONSTRAINT checkout_handoffs_ios_no_amount CHECK (platform <> 'ios' OR gift_minor IS NULL)
);

COMMENT ON TABLE public.checkout_handoffs IS
  'Single-use, 10-minute links from the phone apps to the web checkout. Only the token hash is stored.';

-- Service role only: RLS on with no policies, and no client grants.
ALTER TABLE public.checkout_handoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_handoffs FROM anon, authenticated;
REVOKE ALL ON public.checkout_sessions FROM anon, authenticated;
GRANT ALL ON public.checkout_handoffs TO service_role;

-- -----------------------------------------------------------------------------
-- Donor data in checkout rows is kept for 7 days
--
-- Sessions that never reached a charge are deleted. Recorded ones keep their
-- amounts for reconciliation but lose the donor details, which by then live on
-- the gift itself. Sessions with a charge in doubt (capturing, captured,
-- pending) are left alone: they are the only evidence of the payment.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_stale_checkout_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cutoff   TIMESTAMPTZ := now() - INTERVAL '7 days';
  v_sessions INTEGER;
  v_cleared  INTEGER;
  v_handoffs INTEGER;
BEGIN
  DELETE FROM public.checkout_sessions cs
  WHERE cs.created_at < v_cutoff
    AND cs.state IN ('created', 'approved', 'failed')
    AND cs.validated = false;
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  UPDATE public.checkout_sessions cs
  SET donor_id = NULL, donor_email = NULL, donor_name = NULL, donor_address = NULL
  WHERE cs.created_at < v_cutoff
    AND cs.state = 'recorded'
    AND (cs.donor_id IS NOT NULL OR cs.donor_email IS NOT NULL
         OR cs.donor_name IS NOT NULL OR cs.donor_address IS NOT NULL);
  GET DIAGNOSTICS v_cleared = ROW_COUNT;

  DELETE FROM public.checkout_handoffs ch WHERE ch.created_at < v_cutoff;
  GET DIAGNOSTICS v_handoffs = ROW_COUNT;

  RETURN jsonb_build_object('sessions_deleted', v_sessions,
    'sessions_cleared', v_cleared, 'handoffs_deleted', v_handoffs);
END;
$$;

REVOKE ALL ON FUNCTION public.purge_stale_checkout_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_stale_checkout_data() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'checkout-data-purge') THEN
      PERFORM cron.schedule(
        'checkout-data-purge',
        '50 3 * * *',
        $job$ SELECT public.purge_stale_checkout_data() $job$
      );
    END IF;
  ELSE
    RAISE NOTICE 'pg_cron not installed; checkout data purge not scheduled';
  END IF;
END;
$$;
