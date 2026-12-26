import { useState, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import type { CharityWallet } from "@/types/charityWallet";
import { Logger } from "@/utils/logger";
import { canTransitionOnboardingStatus } from "@/utils/walletOnboarding";

/** Parameters for adding an EOA or Safe wallet via the verify-wallet-control edge function. */
interface VerifiedWalletParams {
  charity_profile_id: string;
  wallet_address: string;
  chain_id: number;
  wallet_type: "eoa" | "safe";
  signature: string;
  message: string;
  signer_count?: number;
  signer_threshold?: number;
}

/** Parameters for adding an institutional wallet via direct insert + file upload. */
interface InstitutionalWalletParams {
  charity_profile_id: string;
  wallet_address: string;
  chain_id: number;
  custodian_name: string;
  attestation_file: File;
}

/** Successful response from the verify-wallet-control edge function. */
interface VerifyWalletResponse {
  success: boolean;
  wallet: CharityWallet;
}

/** Parameters for recording a test transaction against a wallet. */
interface TestTransactionParams {
  txHash: string;
  amount: string;
  tokenAddress: string;
}

/** Maps edge function error codes to user-friendly messages. */
const EDGE_FUNCTION_ERRORS: Record<string, string> = {
  INVALID_SIGNATURE: "Wallet signature verification failed. Please sign again.",
  DUPLICATE_WALLET: "This wallet is already registered for your charity.",
  CHARITY_NOT_FOUND: "Charity profile not found.",
  NOT_OWNER: "You do not have permission to manage this charity's wallets.",
  SAFE_CONFIG_MISMATCH:
    "On-chain Safe configuration does not match submitted values.",
  RATE_LIMITED: "Primary wallet was changed recently. Please wait 24 hours.",
};

/**
 * Parses an error from the edge function or Supabase into a user-friendly message.
 * @param error - The error object from supabase.functions.invoke or table query
 * @returns A user-facing error string
 */
function parseError(error: { message?: string; code?: string } | null): string {
  if (!error) return "An unknown error occurred.";
  if (error.code && EDGE_FUNCTION_ERRORS[error.code]) {
    return EDGE_FUNCTION_ERRORS[error.code];
  }
  return error.message ?? "An unknown error occurred.";
}

/**
 * Hook for CRUD operations on the charity_wallets table with
 * verify-wallet-control Edge Function integration.
 * @returns Wallet CRUD operations and loading/error state
 */
export const useCharityWallets = () => {
  const [wallets, setWallets] = useState<CharityWallet[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Fetches all wallets for a charity (owner view).
   * @param charityProfileId - The charity profile UUID
   * @returns Array of CharityWallet records
   */
  const fetchWallets = useCallback(async (charityProfileId: string) => {
    try {
      setLoading(true);
      setError(null);
      const { data, error: fetchError } = await supabase
        .from("charity_wallets")
        .select("*")
        .eq("charity_profile_id", charityProfileId)
        .order("is_primary", { ascending: false });

      if (fetchError) throw fetchError;
      const rows = (data ?? []) as CharityWallet[];
      setWallets(rows);
      return rows;
    } catch (err) {
      const msg = "Failed to load wallets.";
      setError(msg);
      Logger.error("useCharityWallets.fetchWallets", err);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Fetches only the primary wallet for a charity+chain (public view).
   * @param charityProfileId - The charity profile UUID
   * @param chainId - EVM chain ID
   * @returns The primary CharityWallet or null
   */
  const fetchPrimaryWallet = useCallback(
    async (
      charityProfileId: string,
      chainId: number,
    ): Promise<CharityWallet | null> => {
      try {
        setLoading(true);
        setError(null);
        const { data, error: fetchError } = await supabase
          .from("charity_wallets")
          .select("*")
          .eq("charity_profile_id", charityProfileId)
          .eq("chain_id", chainId)
          .eq("is_primary", true)
          .maybeSingle();

        if (fetchError) {
          if (fetchError.code === "PGRST116") return null;
          throw fetchError;
        }
        return (data as CharityWallet) ?? null;
      } catch (err) {
        const msg = "Failed to load primary wallet.";
        setError(msg);
        Logger.error("useCharityWallets.fetchPrimaryWallet", err);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  /**
   * Adds an EOA or Safe wallet by calling the verify-wallet-control edge function.
   * @param params - Wallet address, signature, chain, and type details
   * @returns The created CharityWallet or null on failure
   */
  const addVerifiedWallet = useCallback(
    async (params: VerifiedWalletParams): Promise<CharityWallet | null> => {
      try {
        setLoading(true);
        setError(null);
        const { data, error: invokeError } =
          await supabase.functions.invoke<VerifyWalletResponse>(
            "verify-wallet-control",
            { body: params },
          );

        if (invokeError) {
          let code = (invokeError as { code?: string }).code;
          let message = (invokeError as { message?: string }).message;
          try {
            const ctx = (invokeError as { context?: Response }).context;
            if (ctx && typeof ctx.json === "function") {
              const body = await ctx.json();
              if (body?.error) code = body.error;
              if (body?.message) message = body.message;
            }
          } catch {
            // Context not JSON or already consumed
          }
          const msg = parseError({ message, code });
          setError(msg);
          Logger.error("useCharityWallets.addVerifiedWallet", invokeError);
          return null;
        }

        if (!data?.success || !data?.wallet) {
          setError("Wallet verification returned an invalid response.");
          return null;
        }

        setWallets((prev) => [...prev, data.wallet]);
        return data.wallet;
      } catch (err) {
        const msg = "Failed to verify and add wallet.";
        setError(msg);
        Logger.error("useCharityWallets.addVerifiedWallet", err);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  /**
   * Adds an institutional wallet via direct insert + attestation file upload.
   * Uploads the PDF to the charity-attestations bucket, then writes the
   * metadata record to charity_wallets.
   * @param params - Profile ID, wallet address, chain, custodian, and file
   * @returns The created CharityWallet or null on failure
   */
  const addInstitutionalWallet = useCallback(
    async (
      params: InstitutionalWalletParams,
    ): Promise<CharityWallet | null> => {
      try {
        setLoading(true);
        setError(null);

        const filePath = `${params.charity_profile_id}/${Date.now()}-${params.attestation_file.name}`;
        const { error: uploadError } = await supabase.storage
          .from("charity-attestations")
          .upload(filePath, params.attestation_file, {
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadError) {
          setError("Failed to upload attestation document.");
          Logger.error(
            "useCharityWallets.addInstitutionalWallet:upload",
            uploadError,
          );
          return null;
        }

        const { data: urlData } = supabase.storage
          .from("charity-attestations")
          .getPublicUrl(filePath);

        // Check if there is an existing primary wallet for this charity + chain
        const { count: primaryCount } = await supabase
          .from("charity_wallets")
          .select("id", { count: "exact", head: true })
          .eq("charity_profile_id", params.charity_profile_id)
          .eq("chain_id", params.chain_id)
          .eq("is_primary", true);

        const isPrimary = (primaryCount ?? 0) === 0;

        const { data, error: insertError } = await supabase
          .from("charity_wallets")
          .insert({
            charity_profile_id: params.charity_profile_id,
            wallet_address: params.wallet_address,
            chain_id: params.chain_id,
            wallet_type: "institutional" as const,
            custodian_name: params.custodian_name,
            custodian_attestation_doc_url: urlData.publicUrl,
            is_primary: isPrimary,
          })
          .select("*")
          .single();

        if (insertError) throw insertError;
        const wallet = data as CharityWallet;
        setWallets((prev) => [...prev, wallet]);
        return wallet;
      } catch (err) {
        const msg = "Failed to add institutional wallet.";
        setError(msg);
        Logger.error("useCharityWallets.addInstitutionalWallet", err);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  /**
   * Swaps the primary designation to a different wallet.
   * Respects the 24-hour rate limit enforced by the DB trigger.
   * @param walletId - The wallet UUID to make primary
   * @returns True on success, false on failure
   */
  const setPrimary = useCallback(
    async (walletId: string): Promise<boolean> => {
      try {
        setLoading(true);
        setError(null);

        const target = wallets.find((w) => w.id === walletId);
        if (!target) {
          setError("Wallet not found.");
          return false;
        }
        if (target.onboarding_status !== "official") {
          setError("Only official wallets can be set as primary.");
          return false;
        }

        const currentPrimary = wallets.find(
          (w) =>
            w.is_primary &&
            w.charity_profile_id === target.charity_profile_id &&
            w.chain_id === target.chain_id,
        );

        if (currentPrimary) {
          const { error: unsetError } = await supabase
            .from("charity_wallets")
            .update({ is_primary: false })
            .eq("id", currentPrimary.id);

          if (unsetError) throw unsetError;
        }

        const { error: setError_ } = await supabase
          .from("charity_wallets")
          .update({ is_primary: true })
          .eq("id", walletId);

        if (setError_) throw setError_;

        setWallets((prev) =>
          prev.map((w) => {
            if (w.id === walletId) return { ...w, is_primary: true };
            if (
              w.id === currentPrimary?.id &&
              w.charity_profile_id === target.charity_profile_id &&
              w.chain_id === target.chain_id
            ) {
              return { ...w, is_primary: false };
            }
            return w;
          }),
        );
        return true;
      } catch (err) {
        const msg =
          err instanceof Error && err.message.includes("24")
            ? "Primary wallet was changed recently. Please wait 24 hours."
            : "Failed to set primary wallet.";
        setError(msg);
        Logger.error("useCharityWallets.setPrimary", err);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [wallets],
  );

  /**
   * Deletes a non-primary wallet.
   * @param walletId - The wallet UUID to delete
   * @returns True on success, false on failure
   */
  const deleteWallet = useCallback(
    async (walletId: string): Promise<boolean> => {
      try {
        setLoading(true);
        setError(null);

        const target = wallets.find((w) => w.id === walletId);
        if (target?.is_primary) {
          setError("Cannot delete the primary wallet.");
          return false;
        }

        const { error: deleteError } = await supabase
          .from("charity_wallets")
          .delete()
          .eq("id", walletId);

        if (deleteError) throw deleteError;
        setWallets((prev) => prev.filter((w) => w.id !== walletId));
        return true;
      } catch (err) {
        const msg = "Failed to delete wallet.";
        setError(msg);
        Logger.error("useCharityWallets.deleteWallet", err);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [wallets],
  );

  /**
   * Records a test transaction against a pending wallet, moving it to
   * test_transaction_sent.
   * @param walletId - The wallet UUID.
   * @param params - Test transaction hash, amount, and token address.
   * @returns True on success, false on failure.
   */
  const recordTestTransaction = useCallback(
    async (
      walletId: string,
      params: TestTransactionParams,
    ): Promise<boolean> => {
      try {
        setLoading(true);
        setError(null);

        const target = wallets.find((w) => w.id === walletId);
        if (!target) {
          setError("Wallet not found.");
          return false;
        }
        if (
          !canTransitionOnboardingStatus(
            target.onboarding_status,
            "test_transaction_sent",
          )
        ) {
          setError("Wallet is not pending a test transaction.");
          return false;
        }

        const { error: updateError } = await supabase
          .from("charity_wallets")
          .update({
            onboarding_status: "test_transaction_sent",
            test_transaction_hash: params.txHash,
            test_transaction_amount: params.amount,
            test_transaction_token_address: params.tokenAddress,
          })
          .eq("id", walletId);

        if (updateError) throw updateError;

        setWallets((prev) =>
          prev.map((w) =>
            w.id === walletId
              ? {
                  ...w,
                  onboarding_status: "test_transaction_sent",
                  test_transaction_hash: params.txHash,
                  test_transaction_amount: params.amount,
                  test_transaction_token_address: params.tokenAddress,
                }
              : w,
          ),
        );
        return true;
      } catch (err) {
        const msg = "Failed to record test transaction.";
        setError(msg);
        Logger.error("useCharityWallets.recordTestTransaction", err);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [wallets],
  );

  /**
   * Confirms a dispatched test transaction, moving the wallet to
   * test_transaction_confirmed.
   * @param walletId - The wallet UUID.
   * @returns True on success, false on failure.
   */
  const confirmTestTransaction = useCallback(
    async (walletId: string): Promise<boolean> => {
      try {
        setLoading(true);
        setError(null);

        const target = wallets.find((w) => w.id === walletId);
        if (!target) {
          setError("Wallet not found.");
          return false;
        }
        if (
          !canTransitionOnboardingStatus(
            target.onboarding_status,
            "test_transaction_confirmed",
          )
        ) {
          setError("Wallet test transaction is not ready to confirm.");
          return false;
        }

        const { data, error: fnError } = await supabase.functions.invoke(
          "verify-test-transaction",
          {
            body: { wallet_id: walletId },
          },
        );

        if (fnError) throw fnError;
        if (!data?.success) {
          const msg = data?.message ?? "Failed to confirm test transaction.";
          setError(msg);
          return false;
        }

        const verifiedWallet = data.wallet as CharityWallet | undefined;
        const confirmedAt =
          verifiedWallet?.test_transaction_confirmed_at ??
          new Date().toISOString();

        setWallets((prev) =>
          prev.map((w) =>
            w.id === walletId
              ? {
                  ...w,
                  ...verifiedWallet,
                  onboarding_status: "test_transaction_confirmed",
                  test_transaction_confirmed_at: confirmedAt,
                }
              : w,
          ),
        );
        return true;
      } catch (err) {
        const msg = "Failed to confirm test transaction.";
        setError(msg);
        Logger.error("useCharityWallets.confirmTestTransaction", err);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [wallets],
  );

  /**
   * Marks a confirmed wallet as official for ongoing donations.
   * @param walletId - The wallet UUID.
   * @returns True on success, false on failure.
   */
  const markOfficial = useCallback(
    async (walletId: string): Promise<boolean> => {
      try {
        setLoading(true);
        setError(null);

        const target = wallets.find((w) => w.id === walletId);
        if (!target) {
          setError("Wallet not found.");
          return false;
        }
        if (
          !canTransitionOnboardingStatus(target.onboarding_status, "official")
        ) {
          setError("Wallet is not ready to be marked official.");
          return false;
        }

        const currentPrimary = wallets.find(
          (w) =>
            w.is_primary &&
            w.id !== walletId &&
            w.charity_profile_id === target.charity_profile_id &&
            w.chain_id === target.chain_id,
        );

        if (currentPrimary) {
          const { error: unsetError } = await supabase
            .from("charity_wallets")
            .update({ is_primary: false })
            .eq("id", currentPrimary.id);

          if (unsetError) throw unsetError;
        }

        const { error: updateError } = await supabase
          .from("charity_wallets")
          .update({ onboarding_status: "official", is_primary: true })
          .eq("id", walletId);

        if (updateError) throw updateError;

        setWallets((prev) =>
          prev.map((w) => {
            if (w.id === walletId) {
              return { ...w, onboarding_status: "official", is_primary: true };
            }
            if (w.id === currentPrimary?.id) {
              return { ...w, is_primary: false };
            }
            return w;
          }),
        );
        return true;
      } catch (err) {
        const msg = "Failed to mark wallet official.";
        setError(msg);
        Logger.error("useCharityWallets.markOfficial", err);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [wallets],
  );

  return {
    wallets,
    loading,
    error,
    fetchWallets,
    fetchPrimaryWallet,
    addVerifiedWallet,
    addInstitutionalWallet,
    setPrimary,
    deleteWallet,
    recordTestTransaction,
    confirmTestTransaction,
    markOfficial,
  };
};
