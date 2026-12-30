/**
 * Where each network is read.
 * @module index-onchain-donations/networks
 */

/**
 * Public addresses, chosen for the block range each serves in one request.
 * Those of other functions serve a hundred blocks at a time, or refuse.
 */
const PUBLIC_RPC_URLS: Readonly<Record<number, string>> = {
  8453: "https://base-rpc.publicnode.com",
  1: "https://eth.drpc.org",
  42161: "https://arb1.arbitrum.io/rpc",
  137: "https://polygon-bor-rpc.publicnode.com",
  43114: "https://avalanche-c-chain-rpc.publicnode.com",
  10: "https://mainnet.optimism.io",
  84532: "https://base-sepolia-rpc.publicnode.com",
  11155420: "https://sepolia.optimism.io",
  421614: "https://sepolia-rollup.arbitrum.io/rpc",
  80002: "https://polygon-amoy-bor-rpc.publicnode.com",
  43113: "https://avalanche-fuji-c-chain-rpc.publicnode.com",
  11155111: "https://sepolia.drpc.org",
};

/**
 * Address to read a network at
 * @param chainId - Chain ID
 * @param getEnv - Reads a function secret
 * @returns The DESIGNATION_RPC_URL_<chainId> secret, or the public address
 */
export function indexRpcUrl(
  chainId: number,
  getEnv: (name: string) => string | undefined,
): string {
  const url =
    getEnv(`DESIGNATION_RPC_URL_${chainId}`) || PUBLIC_RPC_URLS[chainId];
  if (!url) throw new Error(`No network address for chain ${chainId}`);
  return url;
}
