import type { ChainConfig } from "@/config/contracts";

/**
 * Narrows the chain list to the networks the admin enabled.
 *
 * The admin list names mainnets only. The Android test build shows testnets on
 * purpose (VITE_SHOW_TESTNETS), so it keeps them even though the admin list
 * does not name them. The website never passes `keepTestnets`, so its
 * filtering is unchanged.
 * @param chains - Chains available before the admin filter
 * @param supportedNetworks - Admin-enabled chain ids; null while loading or on error
 * @param keepTestnets - Keep testnet chains regardless of the admin list
 * @returns The chains to offer
 */
export function filterChainsByAdminList(
  chains: ChainConfig[],
  supportedNetworks: number[] | null,
  keepTestnets: boolean,
): ChainConfig[] {
  if (!supportedNetworks || supportedNetworks.length === 0) return chains;
  return chains.filter(
    (chain) =>
      supportedNetworks.includes(chain.id) ||
      (keepTestnets && chain.isTestnet === true),
  );
}
