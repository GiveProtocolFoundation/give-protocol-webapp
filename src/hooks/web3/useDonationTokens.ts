import { useCallback, useEffect, useMemo, useState } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import { usePlatformConfig } from "@/hooks/usePlatformConfig";
import {
  CHAIN_CONFIGS,
  CHAIN_IDS,
  getDonationDeployment,
  type ChainId,
} from "@/config/contracts";
import {
  getERC20TokensForChain,
  getTokensForChain,
  type TokenConfig,
} from "@/config/tokens";
import { hideWrappedNative } from "@/utils/donationTokens";
import { readDonationLimits, type DonationLimits } from "@/utils/donationV3";
import { Logger } from "@/utils/logger";
import { useContract } from "./useContract";

/** What DonationV3 reported for one chain. */
interface ContractState {
  chainId: number;
  paused: boolean;
  /** Limits by lower-case token address */
  limits: Record<string, DonationLimits>;
}

/** Currencies a donor can give on the connected chain. */
export interface DonationTokens {
  tokens: TokenConfig[];
  /** Limits for a currency, or null when the contract sets none we know of */
  getLimits: (_token: TokenConfig) => DonationLimits | null;
  /** Whether the contract takes donations directly in the native coin */
  usesV3: boolean;
  paused: boolean;
  /** Read the limits again, for example after a donation */
  refresh: () => void;
}

/**
 * The currencies to offer on the connected chain. The current contract takes
 * the configured ERC-20 tokens. DonationV3 keeps its own list, which can
 * include the native coin, so the app reads that list and offers only what the
 * contract accepts. If it cannot be read, all configured currencies are
 * offered and the contract decides.
 * @returns The currencies, their limits and the contract's paused state
 */
export function useDonationTokens(): DonationTokens {
  const { chainId } = useWeb3();
  const { supportedTokens } = usePlatformConfig();
  const { contract, deployment } = useContract("donation");
  const [state, setState] = useState<ContractState | null>(null);
  const [readCount, setReadCount] = useState(0);

  const activeChainId = (chainId ?? CHAIN_IDS.BASE) as ChainId;
  const usesV3 = getDonationDeployment(activeChainId)?.version === "v3";

  // Tokens switched on by the admin. supportedTokens is null while loading or
  // on fetch error: show all. Test tokens are not in the admin list.
  const candidates = useMemo(() => {
    const all = usesV3
      ? getTokensForChain(activeChainId)
      : getERC20TokensForChain(activeChainId);
    const isV3Testnet =
      usesV3 && CHAIN_CONFIGS[activeChainId]?.isTestnet === true;
    if (!supportedTokens || isV3Testnet) return all;
    return all.filter((token) => supportedTokens.includes(token.symbol));
  }, [activeChainId, supportedTokens, usesV3]);

  useEffect(() => {
    if (
      !contract ||
      deployment?.version !== "v3" ||
      deployment.chainId !== activeChainId
    ) {
      setState(null);
      return undefined;
    }
    let cancelled = false;
    /** Reads the paused flag and every candidate's limits. */
    const load = async (): Promise<void> => {
      const [paused, entries] = await Promise.all([
        contract.getFunction("paused")(),
        Promise.all(
          candidates.map(
            async (token) =>
              [
                token.address.toLowerCase(),
                await readDonationLimits(contract, token.address),
              ] as const,
          ),
        ),
      ]);
      if (cancelled) return;
      setState({
        chainId: activeChainId,
        paused: paused === true,
        limits: Object.fromEntries(entries),
      });
    };
    load().catch((err: unknown) => {
      if (cancelled) return;
      Logger.warn("Could not read donation limits", {
        chainId: activeChainId,
        error: err instanceof Error ? err.message : String(err),
      });
      setState(null);
    });
    // skipcq: JS-0045 -- React requires the effect cleanup arrow; the rule
    // misreads the void|Destructor EffectCallback return type here.
    return () => {
      cancelled = true;
    };
  }, [contract, deployment, activeChainId, candidates, readCount]);

  const current = usesV3 && state?.chainId === activeChainId ? state : null;

  const tokens = useMemo(() => {
    if (!usesV3) return candidates;
    const accepted = current
      ? candidates.filter(
          (token) => current.limits[token.address.toLowerCase()]?.enabled,
        )
      : candidates;
    return hideWrappedNative(accepted, activeChainId);
  }, [usesV3, candidates, current, activeChainId]);

  /** Limits the contract reported for a currency. */
  const getLimits = useCallback(
    (token: TokenConfig): DonationLimits | null =>
      current?.limits[token.address.toLowerCase()] ?? null,
    [current],
  );

  /** Reads the limits again. */
  const refresh = useCallback(() => {
    setReadCount((count) => count + 1);
  }, []);

  return {
    tokens,
    getLimits,
    usesV3,
    paused: current?.paused ?? false,
    refresh,
  };
}
