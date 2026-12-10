import { getEVMChainConfig } from "@/config/chains/evm";

const DEFAULT_EXPLORER_BASE = "https://basescan.org";

/**
 * Builds a block-explorer transaction URL for the given EVM chain ID.
 * Falls back to BaseScan when chainId is absent or unrecognized.
 * @param txHash - On-chain transaction hash
 * @param chainId - Optional EVM chain ID (e.g. 1, 10, 137, 8453, 42161, 43114)
 * @returns Full transaction URL on the chain's block explorer
 */
export function getTransactionExplorerUrl(
  txHash: string,
  chainId?: number | null,
): string {
  const explorerBase =
    (chainId
      ? getEVMChainConfig(chainId)?.blockExplorerUrls?.[0]
      : undefined) || DEFAULT_EXPLORER_BASE;
  return `${explorerBase.replace(/\/+$/, "")}/tx/${txHash}`;
}
