import { useEffect, useMemo, useRef, useState } from "react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import { useCurrencyContext } from "@/contexts/CurrencyContext";
import { usePlatformConfig } from "@/hooks/usePlatformConfig";
import { CHAIN_CONFIGS, type ChainId } from "@/config/contracts";
import {
  scanChainsForFunds,
  type ChainFunds,
  type ChainBalanceReader,
} from "@/services/walletFundsScanner";

/**
 * idle: not connected, still unknown, or the current network could not be checked.
 * checking: lookup in progress.
 * fundedHere: the wallet can donate on its current network.
 * suggest: nothing donatable here, but other supported networks have funds.
 * noneFound: nothing donatable on any supported network that could be checked.
 */
export type NetworkFundsStatus =
  "idle" | "checking" | "fundedHere" | "suggest" | "noneFound";

/** Result of the network funds lookup. */
export interface NetworkFundsSuggestion {
  status: NetworkFundsStatus;
  /** Other networks with donatable funds, largest first */
  suggestions: ChainFunds[];
  /** Networks that could not be checked */
  failedChainIds: number[];
}

const IDLE: NetworkFundsSuggestion = {
  status: "idle",
  suggestions: [],
  failedChainIds: [],
};

/**
 * Detect when the connected wallet has nothing donatable on its current
 * network, and find other supported networks where it does. Read-only: it
 * only queries balances through RPC endpoints.
 * @param read - Optional balance reader (for tests)
 * @returns Status, networks to suggest, and networks that could not be checked
 */
export function useNetworkFundsSuggestion(
  read?: ChainBalanceReader,
): NetworkFundsSuggestion {
  const { address, chainId, isConnected } = useWeb3();
  const { availableChains } = useChain();
  const { supportedTokens } = usePlatformConfig();
  const { tokenPrices } = useCurrencyContext();
  const [result, setResult] = useState<NetworkFundsSuggestion>(IDLE);

  // Prices refresh on a timer; read the latest without restarting the scan.
  const pricesRef = useRef(tokenPrices);
  pricesRef.current = tokenPrices;

  // Suggest only networks of the same kind: never a testnet to a mainnet donor.
  const onTestnet = chainId
    ? CHAIN_CONFIGS[chainId as ChainId]?.isTestnet === true
    : false;
  const evmChainIds = useMemo(
    () =>
      availableChains
        .filter(
          (chain) => chain.chainType === "evm" && chain.isTestnet === onTestnet,
        )
        .map((chain) => chain.id as number),
    [availableChains, onTestnet],
  );
  const chainIdsKey = evmChainIds.join(",");
  const supportedKey = supportedTokens ? supportedTokens.join(",") : "*";

  useEffect(() => {
    if (!isConnected || !address || !chainId) {
      setResult(IDLE);
      return undefined;
    }
    let cancelled = false;
    const supportedSymbols =
      supportedKey === "*" ? null : supportedKey.split(",");
    const otherChainIds = chainIdsKey
      .split(",")
      .filter(Boolean)
      .map(Number)
      .filter((id) => id !== chainId);

    /** Scans the current chain and, if empty, other supported chains for donatable funds. */
    const run = async (): Promise<void> => {
      setResult({ ...IDLE, status: "checking" });
      const here = await scanChainsForFunds({
        address,
        chainIds: [chainId],
        supportedSymbols,
        prices: pricesRef.current,
        read,
      });
      if (cancelled) return;
      if (here.failedChainIds.length > 0) {
        // Could not read the current network: do not nag the donor.
        setResult(IDLE);
        return;
      }
      if (here.funded.length > 0) {
        setResult({ ...IDLE, status: "fundedHere" });
        return;
      }
      const elsewhere = await scanChainsForFunds({
        address,
        chainIds: otherChainIds,
        supportedSymbols,
        prices: pricesRef.current,
        read,
      });
      if (cancelled) return;
      setResult({
        status: elsewhere.funded.length > 0 ? "suggest" : "noneFound",
        suggestions: elsewhere.funded,
        failedChainIds: elsewhere.failedChainIds,
      });
    };

    run().catch(() => {
      if (!cancelled) setResult(IDLE);
    });
    // skipcq: JS-0045 -- React requires the effect cleanup arrow; the rule
    // misreads the void|Destructor EffectCallback return type here.
    return () => {
      cancelled = true;
    };
  }, [address, chainId, isConnected, chainIdsKey, supportedKey, read]);

  return result;
}
