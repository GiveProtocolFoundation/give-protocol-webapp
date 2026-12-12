import { useEffect, useState } from "react";
import { ethers } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";
import type { TokenConfig } from "@/config/tokens";
import { useTokenBalance } from "@/hooks/web3/useTokenBalance";
import { Logger } from "@/utils/logger";
import {
  computeSpendableBalance,
  isWrappedNativeToken,
} from "@/utils/donationTokens";

/**
 * Gas units kept back from the native balance when it may be wrapped:
 * wrap (~45k) + approve (~46k) + donate (~150k), with headroom.
 */
export const WRAP_FLOW_GAS_UNITS = 300000n;

/** Balance available for a donation in the selected token. */
export interface DonationBalance {
  /** Amount the donor can give: token balance, plus wrappable native coin */
  balance: number | null;
  /** Balance of the token itself (WETH for the ETH option) */
  tokenBalance: number | null;
  /** Native coin balance when the option can wrap it, otherwise null */
  nativeBalance: number | null;
  /** Native coin held back for fees */
  gasReserve: number;
  /** Whether the option wraps native coin when the token balance is short */
  canWrapNative: boolean;
  isLoading: boolean;
}

/**
 * Balance a donor can give in the selected token. For the ETH option (WETH
 * under the hood) this adds the native ETH that can be wrapped, minus a gas
 * reserve; for every other token it is the token balance.
 * @param token - Selected donation token
 * @returns Spendable balance and its parts
 */
export function useDonationBalance(token: TokenConfig | null): DonationBalance {
  const { provider, address, isConnected, chainId } = useWeb3();
  const { balance: tokenBalance, isLoading: isLoadingToken } =
    useTokenBalance(token);
  const canWrapNative = isWrappedNativeToken(token, chainId);
  const [nativeBalance, setNativeBalance] = useState<number | null>(null);
  const [gasReserve, setGasReserve] = useState(0);
  const [isLoadingNative, setIsLoadingNative] = useState(false);

  useEffect(() => {
    if (!canWrapNative || !provider || !address || !isConnected) {
      setNativeBalance(null);
      setGasReserve(0);
      return undefined;
    }
    let cancelled = false;
    setIsLoadingNative(true);
    /** Loads the donor's native coin balance and estimates the wrap gas reserve. */
    const load = async (): Promise<void> => {
      try {
        const [wei, feeData] = await Promise.all([
          provider.getBalance(address),
          provider.getFeeData().catch(() => null),
        ]);
        if (cancelled) return;
        const gasPrice = feeData?.maxFeePerGas ?? feeData?.gasPrice ?? null;
        setNativeBalance(Number(ethers.formatEther(wei)));
        setGasReserve(
          gasPrice
            ? Number(ethers.formatEther(gasPrice * WRAP_FLOW_GAS_UNITS))
            : 0,
        );
      } catch (err) {
        if (cancelled) return;
        Logger.warn("Failed to fetch native balance for wrap", {
          error: err instanceof Error ? err.message : String(err),
        });
        // Fall back to the token balance alone rather than guessing.
        setNativeBalance(null);
        setGasReserve(0);
      } finally {
        if (!cancelled) setIsLoadingNative(false);
      }
    };
    load().catch(() => {
      // Errors are handled inside load
    });
    // skipcq: JS-0045 -- React requires the effect cleanup arrow; the rule
    // misreads the void|Destructor EffectCallback return type here.
    return () => {
      cancelled = true;
    };
  }, [canWrapNative, provider, address, isConnected, chainId]);

  return {
    balance: computeSpendableBalance(
      tokenBalance,
      canWrapNative ? nativeBalance : null,
      gasReserve,
    ),
    tokenBalance,
    nativeBalance: canWrapNative ? nativeBalance : null,
    gasReserve,
    canWrapNative,
    isLoading: isLoadingToken || (canWrapNative && isLoadingNative),
  };
}
