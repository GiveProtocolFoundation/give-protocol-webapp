-- Wallet designation: let a Safe prove control with a transaction (MVP-CHR-07).
--
-- The Safe{Wallet} phone app cannot sign messages over WalletConnect; it only
-- sends transactions. Such a Safe proves control by executing a zero-value
-- transaction whose calldata is a one-time challenge. A pending row now says
-- which proof it waits for:
--   proof_method  'signature' (default, the existing message flow) or 'safe_tx'
--   proof_data    the exact calldata the Safe must execute (safe_tx only)
--   safe_tx_hash  the Safe transaction hash the wallet returned, when known

ALTER TABLE wallet_designation_pending_contract_sigs
  ADD COLUMN IF NOT EXISTS proof_method TEXT NOT NULL DEFAULT 'signature',
  ADD COLUMN IF NOT EXISTS proof_data TEXT,
  ADD COLUMN IF NOT EXISTS safe_tx_hash TEXT;

ALTER TABLE wallet_designation_pending_contract_sigs
  DROP CONSTRAINT IF EXISTS wallet_designation_pending_contract_sigs_proof_check;
ALTER TABLE wallet_designation_pending_contract_sigs
  ADD CONSTRAINT wallet_designation_pending_contract_sigs_proof_check
  CHECK (
    (proof_method = 'signature')
    OR (proof_method = 'safe_tx' AND proof_data IS NOT NULL)
  );
