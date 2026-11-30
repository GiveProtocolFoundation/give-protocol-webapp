-- =============================================================================
-- GP-47 / GP-80: server-issued, single-use wallet challenges
--
-- Audit: give-protocol-contracts/AUDIT_FINDINGS.md (GP-47, GP-80)
-- Plan:  FIX_PLAN_GP-47_GP-48.md, section 5
--
-- wallet-auth-challenge inserts a row holding the exact message to be signed;
-- wallet-auth (purpose sign_in) and link-wallet (purpose link) consume it once
-- with a conditional UPDATE ... RETURNING and verify the signature against the
-- stored message. Only the service role touches this table.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.wallet_auth_challenges (
  nonce        text PRIMARY KEY CHECK (nonce ~ '^[0-9a-f]{64}$'),
  purpose      text NOT NULL CHECK (purpose IN ('sign_in', 'link')),
  address      text NOT NULL CHECK (address ~ '^0x[0-9a-f]{40}$'),
  chain_id     integer NOT NULL,
  domain       text NOT NULL,
  user_id      uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message      text NOT NULL,
  issued_at    timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz NULL,
  ip           text NULL,
  CONSTRAINT wallet_auth_challenges_link_has_user
    CHECK (purpose <> 'link' OR user_id IS NOT NULL)
);

COMMENT ON TABLE public.wallet_auth_challenges IS
  'Single-use wallet sign-in and link challenges (GP-47, GP-80). Service role only.';

ALTER TABLE public.wallet_auth_challenges ENABLE ROW LEVEL SECURITY;
-- No policies: anon and authenticated have no access.
REVOKE ALL ON public.wallet_auth_challenges FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS wallet_auth_challenges_expires_at_idx
  ON public.wallet_auth_challenges (expires_at);
CREATE INDEX IF NOT EXISTS wallet_auth_challenges_address_open_idx
  ON public.wallet_auth_challenges (address)
  WHERE consumed_at IS NULL;

-- Daily cleanup of rows more than a day past expiry, when pg_cron is present.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'wallet-auth-challenges-cleanup') THEN
      PERFORM cron.schedule(
        'wallet-auth-challenges-cleanup',
        '40 3 * * *',
        $job$ DELETE FROM public.wallet_auth_challenges WHERE expires_at < now() - interval '1 day' $job$
      );
    END IF;
  ELSE
    RAISE NOTICE 'pg_cron not installed; wallet_auth_challenges cleanup not scheduled';
  END IF;
END;
$$;
