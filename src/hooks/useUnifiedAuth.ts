import { useState, useCallback, useMemo, useEffect } from "react";
import { useAuth as useAuthContext } from "@/contexts/AuthContext";
import { useWeb3 } from "@/contexts/Web3Context";
import { useToast } from "@/contexts/ToastContext";
import { supabase } from "@/lib/supabase";

import { ENV } from "@/config/env";
import { CHAIN_IDS } from "@/config/contracts";
import { Logger } from "@/utils/logger";
import { ethers } from "ethers";
import type { ChainType, UnifiedWalletProvider } from "@/types/wallet";
import { usePasskeyAuth } from "@/hooks/usePasskeyAuth";
import { getAppBaseUrl } from "@/config/appUrl";

interface UserIdentity {
  id: string;
  user_id: string;
  wallet_address: string | null;
  primary_auth_method: "email" | "wallet" | "passkey";
  wallet_linked_at: string | null;
}

interface UnifiedUser {
  id: string;
  email: string | null;
  role: "donor" | "charity" | "volunteer" | "admin";
  walletAddress: string | null;
  authMethod: "email" | "wallet" | "passkey";
  displayName: string | null;
}

/** Current step in the wallet-based authentication flow. */
export type WalletAuthStep =
  "connecting" | "signing" | "verifying" | "session" | null;

interface UnifiedAuthState {
  user: UnifiedUser | null;
  isAuthenticated: boolean;
  authMethod: "email" | "wallet" | "passkey" | null;
  email: string | null;
  walletAddress: string | null;
  isWalletConnected: boolean;
  isWalletLinked: boolean;
  isPasskeySupported: boolean;
  chainId: number | null;
  role: "donor" | "charity" | "volunteer" | "admin";
  loading: boolean;
  walletAuthStep: WalletAuthStep;
  error: string | null;

  signInWithEmail: (_email: string, _password: string) => Promise<void>;
  signUpWithEmail: (
    _email: string,
    _password: string,
    _metadata?: Record<string, unknown>,
  ) => Promise<void>;
  signInWithWallet: (
    _accountType?: "donor" | "charity",
    _walletInfo?: {
      wallet: UnifiedWalletProvider;
      chainType: ChainType;
      address: string;
    },
  ) => Promise<void>;
  signInWithPasskey: () => Promise<void>;
  registerPasskey: (_deviceName?: string) => Promise<void>;
  signUpWithPasskey: (
    _email: string,
    _metadata?: Record<string, unknown>,
  ) => Promise<void>;
  sendSignInLink: (_email: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  linkWallet: () => Promise<void>;
  unlinkWallet: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** Chains a wallet sign-in may name (the MVP chains). */
const SIGN_IN_CHAIN_IDS: readonly number[] = [
  CHAIN_IDS.ETHEREUM,
  CHAIN_IDS.BASE,
  CHAIN_IDS.ARBITRUM,
  CHAIN_IDS.POLYGON,
  CHAIN_IDS.AVALANCHE,
];

/**
 * Picks the chain id written into the sign-in message: the wallet's current
 * chain when it is an MVP chain, otherwise Ethereum mainnet, so a wallet on
 * another network can still sign in without switching.
 * @param chainId - Chain id reported by the wallet, if known
 * @returns Chain id for the challenge
 */
export function resolveSignInChainId(
  chainId: number | bigint | string | null | undefined,
): number {
  const n =
    typeof chainId === "string" ? Number(chainId) : Number(chainId ?? 0);
  return SIGN_IN_CHAIN_IDS.includes(n) ? n : CHAIN_IDS.ETHEREUM;
}

interface WalletChallenge {
  nonce: string;
  message: string;
}

/**
 * Requests a single-use, server-built message for the wallet to sign
 * (GP-47, GP-80). The message is signed exactly as returned; the client never
 * composes it.
 * @param address - Wallet address
 * @param chainId - Chain id for the message
 * @param purpose - "sign_in" or "link"
 * @param bearer - Anon key for sign-in, user access token for link
 * @returns The nonce and message
 */
export async function requestWalletChallenge(
  address: string,
  chainId: number,
  purpose: "sign_in" | "link",
  bearer: string,
): Promise<WalletChallenge> {
  const response = await fetch(
    `${ENV.SUPABASE_URL}/functions/v1/wallet-auth-challenge`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bearer}`,
        apikey: ENV.SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ address, chainId, purpose }),
    },
  );
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.error ?? "Could not start wallet sign-in");
  }
  return { nonce: data.nonce, message: data.message };
}

/**
 * Reads the chain id from an EIP-1193 provider, if it exposes one.
 * @param provider - Wallet provider
 * @returns Chain id, or null when unavailable
 */
async function readEip1193ChainId(provider: unknown): Promise<number | null> {
  const ethProvider = provider as {
    request?: (_args: { method: string }) => Promise<unknown>;
  };
  if (!ethProvider || typeof ethProvider.request !== "function") return null;
  try {
    const hex = await ethProvider.request({ method: "eth_chainId" });
    return typeof hex === "string" ? Number.parseInt(hex, 16) : null;
  } catch {
    return null;
  }
}

/**
 * Unified authentication hook that merges Supabase auth (Web2) and wallet
 * connection (Web3) into a single identity-aware interface.
 */
export function useUnifiedAuth(): UnifiedAuthState {
  const auth = useAuthContext();
  const web3 = useWeb3();
  const passkey = usePasskeyAuth();
  const { showToast } = useToast();
  const [identity, setIdentity] = useState<UserIdentity | null>(null);
  const [loading, setLoading] = useState(false);
  const [walletAuthStep, setWalletAuthStep] = useState<WalletAuthStep>(null);
  const [error, setError] = useState<string | null>(null);

  // Fetch the user_identities record when the auth user changes
  useEffect(() => {
    if (!auth.user) {
      setIdentity(null);
      return undefined;
    }

    const currentUser = auth.user;
    let cancelled = false;

    /** Loads the user_identities record from Supabase for the current user. */
    const fetchIdentity = async () => {
      const { data, error: fetchError } = await supabase
        .from("user_identities")
        .select("*")
        .eq("user_id", currentUser.id)
        .single();

      if (!cancelled) {
        if (fetchError) {
          // Identity record may not exist yet for existing users
          Logger.info("No user_identities record found", {
            userId: currentUser.id,
          });
        } else {
          setIdentity(data as UserIdentity);
        }
      }
    };

    fetchIdentity();
    return () => {
      cancelled = true;
    };
  }, [auth.user]);

  const isAuthenticated = Boolean(auth.user);
  const authMethod =
    identity?.primary_auth_method ?? (auth.user ? "email" : null);
  const isWalletLinked = Boolean(identity?.wallet_address);
  const resolvedRole = (auth.userType ?? "donor") as UnifiedAuthState["role"];

  const unifiedUser = useMemo<UnifiedUser | null>(() => {
    if (!auth.user) return null;
    return {
      id: auth.user.id,
      email: auth.user.email ?? null,
      role: resolvedRole,
      walletAddress: identity?.wallet_address ?? null,
      authMethod: authMethod as "email" | "wallet",
      displayName: (auth.user.user_metadata?.name as string) ?? null,
    };
  }, [auth.user, resolvedRole, identity?.wallet_address, authMethod]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      try {
        setLoading(true);
        setError(null);

        // Use AuthContext login without account type enforcement
        // Pass 'donor' as the accountType for backward compatibility
        // but the unified flow doesn't enforce the split
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (signInError) {
          throw signInError;
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to sign in";
        setError(message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      metadata: Record<string, unknown> = {},
    ) => {
      try {
        setLoading(true);
        setError(null);

        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            // `type` last so caller metadata cannot override it. The server
            // decides the role regardless (GP-48); this keeps the request honest.
            data: { ...metadata, type: "donor" },
            // Encode the email so the expired-link screen can offer a
            // one-click resend without asking the user to retype it.
            emailRedirectTo: `${getAppBaseUrl()}/auth/callback?email=${encodeURIComponent(email)}`,
          },
        });

        if (signUpError) {
          throw signUpError;
        }

        if (!data.user) {
          throw new Error("Failed to create account");
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to sign up";
        setError(message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const signInWithWallet = useCallback(
    async (
      // Kept for caller compatibility; the server decides the role (GP-48).
      _accountType: "donor" | "charity" = "donor",
      walletInfo?: {
        wallet: UnifiedWalletProvider;
        chainType: ChainType;
        address: string;
      },
    ) => {
      try {
        setLoading(true);
        setWalletAuthStep("connecting");
        setError(null);

        let address: string;
        let chainId: number | null;
        let sign: (_message: string) => Promise<string>;

        if (walletInfo) {
          // Polkadot and Solana sign-in return with their own challenge flow
          // (decision D4); stop before asking the user to sign anything.
          if (walletInfo.chainType !== "evm") {
            throw new Error(
              "Polkadot and Solana sign-in are not available yet. Please use an EVM wallet.",
            );
          }
          // Use the wallet provider passed by the caller to ensure the correct
          // extension is used (prevents Phantom from hijacking MetaMask via window.ethereum)
          address = walletInfo.address;
          chainId = await readEip1193ChainId(walletInfo.wallet.providers.evm);
          sign = (message) => walletInfo.wallet.signMessage(message, "evm");
        } else {
          // No wallet info passed: use the wallet already connected through
          // Web3Context (any provider, including WalletConnect). Only fall back
          // to an injected browser wallet when nothing is connected.
          if (!web3.provider) {
            if (typeof window !== "undefined" && !("ethereum" in window)) {
              throw new Error(
                "No wallet detected. Connect a wallet first, or install a browser wallet extension such as MetaMask (https://metamask.io).",
              );
            }
            await web3.connect();
          }

          const provider =
            web3.provider ??
            (typeof window !== "undefined" && window.ethereum
              ? new ethers.BrowserProvider(window.ethereum)
              : null);
          if (!provider) {
            throw new Error("No wallet provider available");
          }

          const signer = await (provider as ethers.BrowserProvider).getSigner();
          address = await signer.getAddress();
          chainId = Number(
            (await (provider as ethers.BrowserProvider).getNetwork()).chainId,
          );
          sign = (message) => signer.signMessage(message);
        }

        const challenge = await requestWalletChallenge(
          address,
          resolveSignInChainId(chainId),
          "sign_in",
          ENV.SUPABASE_ANON_KEY,
        );

        setWalletAuthStep("signing");
        const signature = await sign(challenge.message);

        setWalletAuthStep("verifying");
        const fnResponse = await fetch(
          `${ENV.SUPABASE_URL}/functions/v1/wallet-auth`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`,
              apikey: ENV.SUPABASE_ANON_KEY,
            },
            body: JSON.stringify({ nonce: challenge.nonce, signature }),
          },
        );

        const data = await fnResponse.json();

        if (!fnResponse.ok || !data?.success) {
          Logger.error("[wallet-auth] Failed response", { data });
          throw new Error(data?.error ?? "Wallet authentication failed");
        }

        setWalletAuthStep("session");
        // Set the session from the edge function response
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });

        if (sessionError) {
          throw sessionError;
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Wallet sign-in failed";
        setError(message);
        throw err;
      } finally {
        setLoading(false);
        setWalletAuthStep(null);
      }
    },
    [web3],
  );

  const linkWallet = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      if (!auth.user) {
        throw new Error("You must be signed in to link a wallet");
      }

      if (!web3.isConnected) {
        await web3.connect();
      }

      const walletProvider = web3.provider;
      if (!walletProvider) {
        throw new Error("No wallet provider available");
      }
      const signer = await (
        walletProvider as ethers.BrowserProvider
      ).getSigner();
      const address = await signer.getAddress();

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        throw new Error("No active session");
      }

      // The challenge is bound to this account server-side (GP-80).
      const network = await (
        walletProvider as ethers.BrowserProvider
      ).getNetwork();
      const challenge = await requestWalletChallenge(
        address,
        resolveSignInChainId(network.chainId),
        "link",
        session.access_token,
      );
      const signature = await signer.signMessage(challenge.message);

      const response = await fetch(
        `${ENV.SUPABASE_URL}/functions/v1/link-wallet`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
            apikey: ENV.SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({ nonce: challenge.nonce, signature }),
        },
      );

      const result = await response.json();

      if (!result.success) {
        throw new Error(result.error ?? "Failed to link wallet");
      }

      // Refresh identity state
      setIdentity((prev) =>
        prev
          ? {
              ...prev,
              wallet_address: result.walletAddress,
              wallet_linked_at: result.linkedAt,
            }
          : null,
      );
      showToast({
        type: "success",
        title: "Wallet linked",
        message: "Your wallet has been linked to this account.",
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to link wallet";
      showToast({ type: "error", title: "Link failed", message });
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auth.user, web3, showToast]);

  const unlinkWallet = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      if (!auth.user) {
        throw new Error("You must be signed in to unlink a wallet");
      }

      const { error: updateError } = await supabase
        .from("user_identities")
        .update({
          wallet_address: null,
          wallet_linked_at: null,
        })
        .eq("user_id", auth.user.id);

      if (updateError) {
        throw updateError;
      }

      setIdentity((prev) =>
        prev
          ? {
              ...prev,
              wallet_address: null,
              wallet_linked_at: null,
            }
          : null,
      );
      showToast({
        type: "success",
        title: "Wallet unlinked",
        message: "Your wallet has been removed from this account.",
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to unlink wallet";
      showToast({ type: "error", title: "Unlink failed", message });
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auth.user, showToast]);

  const signInWithPasskey = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      await passkey.loginWithPasskey();
      // Session is set inside usePasskeyAuth via supabase.auth.setSession
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Passkey sign-in failed";
      // Don't set error for user cancellation
      if (
        !message.includes("cancelled") &&
        !message.includes("AbortError") &&
        !message.includes("NotAllowedError")
      ) {
        setError(message);
      }
      throw err;
    } finally {
      setLoading(false);
    }
  }, [passkey]);

  const registerPasskey = useCallback(
    async (deviceName?: string) => {
      try {
        setLoading(true);
        setError(null);
        await passkey.registerPasskey(deviceName);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Passkey registration failed";
        if (
          !message.includes("cancelled") &&
          !message.includes("AbortError") &&
          !message.includes("NotAllowedError")
        ) {
          setError(message);
        }
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [passkey],
  );

  /**
   * Starts passkey sign-up by emailing a link. The passkey is added on the
   * page the link opens, so an account only ever holds a verified address.
   */
  const signUpWithPasskey = useCallback(
    async (email: string, metadata: Record<string, unknown> = {}) => {
      try {
        setLoading(true);
        setError(null);
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email,
          options: {
            data: { ...metadata, type: "donor", auth_method: "passkey" },
            emailRedirectTo: `${getAppBaseUrl()}/auth/callback?passkey=setup&email=${encodeURIComponent(email)}`,
          },
        });
        if (otpError) throw otpError;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Passkey sign-up failed";
        setError(message);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  /**
   * Emails a one-time sign-in link, the backup when a passkey cannot be used.
   * Never creates an account, and answers the same for unknown addresses.
   */
  const sendSignInLink = useCallback(async (email: string) => {
    try {
      setLoading(true);
      setError(null);
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${getAppBaseUrl()}/auth/callback?email=${encodeURIComponent(email)}`,
        },
      });
      if (otpError && otpError.code !== "otp_disabled") throw otpError;
    } finally {
      setLoading(false);
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      await auth.loginWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to sign in with Google";
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [auth]);

  const signInWithApple = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "apple",
        options: { redirectTo: `${getAppBaseUrl()}/auth/callback` },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to sign in with Apple";
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      if (web3.isConnected) {
        await web3.disconnect();
      }
      await supabase.auth.signOut();

      setIdentity(null);
      window.location.href = "/auth";
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to sign out";
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [web3]);

  return {
    user: unifiedUser,
    isAuthenticated,
    authMethod: authMethod as "email" | "wallet" | "passkey" | null,
    email: auth.user?.email ?? null,
    walletAddress: identity?.wallet_address ?? web3.address,
    isWalletConnected: web3.isConnected,
    isWalletLinked,
    isPasskeySupported: passkey.isSupported,
    chainId: web3.chainId,
    role: resolvedRole,
    loading: loading || auth.loading || passkey.loading,
    walletAuthStep,
    error: error ?? passkey.error,
    signInWithEmail,
    signUpWithEmail,
    signInWithWallet,
    signInWithPasskey,
    registerPasskey,
    signUpWithPasskey,
    sendSignInLink,
    signInWithGoogle,
    signInWithApple,
    linkWallet,
    unlinkWallet,
    signOut,
  };
}
