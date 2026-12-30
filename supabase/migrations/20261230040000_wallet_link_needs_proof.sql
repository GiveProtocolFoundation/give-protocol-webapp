-- =============================================================================
-- Wallet links are written by the server only
--
-- user_identities says which wallet belongs to which account. The link-wallet
-- and wallet-auth functions write it after checking a signature. The policies
-- also let the browser write it, with no signature: anyone could insert a row,
-- and a signed-in person could put any wallet on their own row.
--
-- Now a signed-in person can read their row and remove their wallet from it,
-- which is all the app does from the browser.
-- =============================================================================

DROP POLICY IF EXISTS "Service role can insert identities" ON public.user_identities;
DROP POLICY IF EXISTS "Users can update own identity" ON public.user_identities;

CREATE POLICY "Users can unlink own wallet" ON public.user_identities
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()) AND wallet_address IS NULL);

REVOKE ALL ON public.user_identities FROM anon, authenticated;
GRANT SELECT ON public.user_identities TO authenticated;
GRANT UPDATE (wallet_address, wallet_linked_at) ON public.user_identities TO authenticated;
