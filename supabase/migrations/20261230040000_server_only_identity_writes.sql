-- =============================================================================
-- Wallet links, passkeys and payout wallets change on the server only
--
-- The functions that link a wallet, register a passkey or change a payout
-- wallet check a proof first and write with the service role, which skips row
-- level security. These tables also had policies "for the service role" that in
-- fact applied to everyone, so the browser could write without the proof.
--
-- Safe to run more than once: it was applied to production on 2026-12-30,
-- before this file was merged.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Wallet links. From the browser the app reads a person's own row and
--    removes their wallet from it. Nothing else.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Service role can insert identities" ON public.user_identities;
DROP POLICY IF EXISTS "Users can update own identity" ON public.user_identities;

DROP POLICY IF EXISTS "Users can unlink own wallet" ON public.user_identities;
CREATE POLICY "Users can unlink own wallet" ON public.user_identities
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND wallet_address IS NULL);

REVOKE ALL ON public.user_identities FROM anon, authenticated;
GRANT SELECT ON public.user_identities TO authenticated;
GRANT UPDATE (wallet_address, wallet_linked_at) ON public.user_identities TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Passkeys. From the browser a person lists and deletes their own.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Service role can insert passkeys" ON public.user_passkeys;
DROP POLICY IF EXISTS "Service role can update passkeys" ON public.user_passkeys;
DROP POLICY IF EXISTS "Service role can manage challenges" ON public.passkey_challenges;

REVOKE ALL ON public.user_passkeys FROM anon, authenticated;
GRANT SELECT, DELETE ON public.user_passkeys TO authenticated;
REVOKE ALL ON public.passkey_challenges FROM anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Payout wallets. A charity manages its list of wallets in charity_wallets
--    from the browser, and marking one official copied it to the payout address
--    at once. A payout address changes only through the designation flow, which
--    checks a signature and holds the change (MVP-CHR-07), so a change made from
--    the browser is no longer copied.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_official_wallet_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF NEW.onboarding_status = 'official' AND NEW.is_primary = true THEN
    UPDATE public.charity_profiles
    SET wallet_address = NEW.wallet_address
    WHERE id = NEW.charity_profile_id
      AND wallet_address IS DISTINCT FROM NEW.wallet_address;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_official_wallet_to_profile() FROM PUBLIC, anon, authenticated;
