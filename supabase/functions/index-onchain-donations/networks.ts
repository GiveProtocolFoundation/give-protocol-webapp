/**
 * Where each network is read.
 * @module index-onchain-donations/networks
 */

/**
 * Public addresses, chosen for the block range each serves in one request.
 * Those of other functions serve a hundred blocks at a time, or refuse. Where
 * there are two, the second is asked when the first fails: on Ethereum none
 * serves large ranges and older blocks reliably.
 */
const PUBLIC_RPC_URLS: Readonly<Record<number, readonly string[]>> = {
  8453: ["https://base-rpc.publicnode.com"],
  1: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  42161: ["https://arb1.arbitrum.io/rpc"],
  137: ["https://polygon-bor-rpc.publicnode.com"],
  43114: ["https://avalanche-c-chain-rpc.publicnode.com"],
  10: ["https://mainnet.optimism.io"],
  84532: ["https://base-sepolia-rpc.publicnode.com"],
  11155420: ["https://sepolia.optimism.io"],
  421614: ["https://sepolia-rollup.arbitrum.io/rpc"],
  80002: ["https://polygon-amoy-bor-rpc.publicnode.com"],
  43113: ["https://avalanche-fuji-c-chain-rpc.publicnode.com"],
  11155111: [
    "https://ethereum-sepolia-rpc.publicnode.com",
    "https://sepolia.drpc.org",
  ],
};

/**
 * Addresses to read a network at
 * @param chainId - Chain ID
 * @param getEnv - Reads a function secret
 * @returns The DESIGNATION_RPC_URL_<chainId> secret, or the public addresses
 */
export function indexRpcUrls(
  chainId: number,
  getEnv: (name: string) => string | undefined,
): readonly string[] {
  const secret = getEnv(`DESIGNATION_RPC_URL_${chainId}`);
  const urls = secret ? [secret] : PUBLIC_RPC_URLS[chainId];
  if (!urls) throw new Error(`No network address for chain ${chainId}`);
  return urls;
}

/**
 * Ask each source in turn until one answers
 * @param sources - Sources, best first
 * @param ask - Question to put to a source
 * @returns The first answer; the last source's error when none answers
 */
export async function firstAnswer<Source, Answer>(
  sources: readonly Source[],
  ask: (source: Source) => Promise<Answer>,
): Promise<Answer> {
  let failure: unknown = new Error("Nothing to ask");
  for (const source of sources) {
    try {
      return await ask(source);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}
