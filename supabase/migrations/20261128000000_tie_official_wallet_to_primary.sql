-- =============================================================================
-- Migration: Tie official wallet onboarding status to is_primary and
--   charity_profiles.wallet_address
-- Description:
--   1. Enforces in validate_charity_wallet() that only wallets with
--      onboarding_status = 'official' can have is_primary = true.
--   2. Adds an AFTER INSERT OR UPDATE trigger on charity_wallets so whenever
--      an official wallet is primary (either newly marked official+primary or
--      swapped to primary), charity_profiles.wallet_address stays in sync.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Enforce official status for primary wallets in validate_charity_wallet()
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.validate_charity_wallet()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Safe multisig: requires valid signer configuration
  IF NEW.wallet_type = 'safe' THEN
    IF NEW.signer_count IS NULL OR NEW.signer_count < 2 THEN
      RAISE EXCEPTION 'Safe wallets require signer_count >= 2';
    END IF;
    IF NEW.signer_threshold IS NULL OR NEW.signer_threshold < 1 THEN
      RAISE EXCEPTION 'Safe wallets require signer_threshold >= 1';
    END IF;
    IF NEW.signer_threshold > NEW.signer_count THEN
      RAISE EXCEPTION 'signer_threshold cannot exceed signer_count';
    END IF;
    IF NEW.proof_of_control_verified_at IS NULL THEN
      RAISE EXCEPTION 'Safe wallets require proof_of_control_verified_at';
    END IF;
  END IF;

  -- Institutional custody: requires custodian details
  IF NEW.wallet_type = 'institutional' THEN
    IF NEW.custodian_name IS NULL OR NEW.custodian_name = '' THEN
      RAISE EXCEPTION 'Institutional wallets require custodian_name';
    END IF;
    IF NEW.custodian_attestation_doc_url IS NULL OR NEW.custodian_attestation_doc_url = '' THEN
      RAISE EXCEPTION 'Institutional wallets require custodian_attestation_doc_url';
    END IF;
  END IF;

  -- Single-signer EOA: requires explicit risk acknowledgment
  IF NEW.wallet_type = 'eoa' THEN
    IF NEW.risk_acknowledgment_at IS NULL THEN
      RAISE EXCEPTION 'EOA wallets require risk_acknowledgment_at';
    END IF;
    IF NEW.risk_acknowledgment_user_id IS NULL THEN
      RAISE EXCEPTION 'EOA wallets require risk_acknowledgment_user_id';
    END IF;
  END IF;

  -- All types: require proof of control OR custodian attestation
  IF NEW.wallet_type IN ('eoa', 'safe') AND NEW.proof_of_control_verified_at IS NULL THEN
    RAISE EXCEPTION '% wallets require proof_of_control_verified_at', NEW.wallet_type;
  END IF;
  IF NEW.wallet_type = 'institutional' AND NEW.custodian_attestation_doc_url IS NULL THEN
    RAISE EXCEPTION 'Institutional wallets require custodian_attestation_doc_url';
  END IF;

  -- Only official wallets can be designated primary
  IF NEW.is_primary = true AND NEW.onboarding_status <> 'official' THEN
    RAISE EXCEPTION 'Only official wallets can be set as primary';
  END IF;

  -- 24h rate-limit on is_primary swap
  IF TG_OP = 'UPDATE' AND NEW.is_primary = true AND OLD.is_primary = false THEN
    IF EXISTS (
      SELECT 1 FROM public.charity_wallets
      WHERE charity_profile_id = NEW.charity_profile_id
        AND chain_id = NEW.chain_id
        AND is_primary = true
        AND id <> NEW.id
        AND updated_at > NOW() - INTERVAL '24 hours'
    ) THEN
      RAISE EXCEPTION 'Primary wallet swap rate-limited: must wait 24 hours between swaps';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Sync official primary wallet address to charity_profiles.wallet_address
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sync_official_wallet_to_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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

DROP TRIGGER IF EXISTS trg_sync_official_wallet_to_profile ON public.charity_wallets;
CREATE TRIGGER trg_sync_official_wallet_to_profile
  AFTER INSERT OR UPDATE OF onboarding_status, is_primary, wallet_address
  ON public.charity_wallets
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_official_wallet_to_profile();

COMMENT ON FUNCTION public.sync_official_wallet_to_profile() IS
  'Keeps charity_profiles.wallet_address synced whenever an official charity_wallets row is marked primary.';
