/**
 * Read-only lookup of a wallet's donatable balances across supported chains.
 *
 * Used when the connected wallet holds nothing donatable on its current
 * network, to find another supported network where it does and invite the
 * donor to switch. Only balanceOf / eth_getBalance calls are made, through
 * public or configured RPC endpoints; nothing is signed or sent.
 */

import { ethers } from "ethers";
import { CHAIN_CONFIGS, CHAIN_IDS, type ChainId } from "@/config/contracts";
import { getEnv } from "@/config/env";
import type { TokenConfig } from "@/config/tokens";
import { Logger } from "@/utils/logger";
import {
  getDisplaySymbol,
  getDonatableTokens,
  isDonatableBalance,
} from "@/utils/donationTokens";

const BALANCE_OF_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
];

/** Per-chain lookup timeout, so one slow RPC cannot hold up the suggestion. */
export const CHAIN_SCAN_TIMEOUT_MS = 8000;

/** Env vars that can override the public RPC endpoint for a chain. */
const RPC_ENV_VARS: Partial<Record<ChainId, string>> = {
  [CHAIN_IDS.ETHEREUM]: "VITE_ETHEREUM_RPC_URL",
  [CHAIN_IDS.BASE]: "VITE_BASE_RPC_URL",
  [CHAIN_IDS.OPTIMISM]: "VITE_OPTIMISM_RPC_URL",
  [CHAIN_IDS.ARBITRUM]: "VITE_ARBITRUM_RPC_URL",
  [CHAIN_IDS.POLYGON]: "VITE_POLYGON_RPC_URL",
  [CHAIN_IDS.AVALANCHE]: "VITE_AVALANCHE_RPC_URL",
  [CHAIN_IDS.BASE_SEPOLIA]: "VITE_BASE_SEPOLIA_RPC_URL",
  [CHAIN_IDS.OPTIMISM_SEPOLIA]: "VITE_OPTIMISM_SEPOLIA_RPC_URL",
  [CHAIN_IDS.ETHEREUM_SEPOLIA]: "VITE_ETHEREUM_SEPOLIA_RPC_URL",
  [CHAIN_IDS.ARBITRUM_SEPOLIA]: "VITE_ARBITRUM_SEPOLIA_RPC_URL",
  [CHAIN_IDS.POLYGON_AMOY]: "VITE_POLYGON_AMOY_RPC_URL",
  [CHAIN_IDS.AVALANCHE_FUJI]: "VITE_AVALANCHE_FUJI_RPC_URL",
};

/** A donatable balance found on a chain. */
export interface FoundBalance {
  /** Token as configured (contract symbol, e.g. WETH or ETH for native) */
  token: TokenConfig;
  /** Symbol shown to donors (ETH for WETH) */
  displaySymbol: string;
  /** Balance in token units */
  balance: number;
}

/** Donatable funds on one chain. */
export interface ChainFunds {
  chainId: number;
  chainName: string;
  /** Donatable balances, largest value first when prices are known */
  balances: FoundBalance[];
  /** Whether the wallet has any native coin there to pay fees */
  hasGas: boolean;
}

/** Result of scanning several chains. */
export interface FundsScanResult {
  /** Chains with donatable funds */
  funded: ChainFunds[];
  /** Chains whose lookup failed or timed out */
  failedChainIds: number[];
}

/** Reads raw balances (symbol → token units) for tokens on a chain. */
export type ChainBalanceReader = (
  _chainId: number,
  _address: string,
  _tokens: TokenConfig[],
) => Promise<Record<string, number>>;

/**
 * RPC endpoints to try for a chain: the configured env var first, then the
 * chain's public endpoints (all of which the CSP allows).
 * @param chainId - Chain to look up
 * @returns Ordered list of RPC URLs
 */
export function getRpcCandidates(chainId: number): string[] {
  const envVar = RPC_ENV_VARS[chainId as ChainId];
  const fromEnv = envVar ? getEnv(envVar) : undefined;
  const publicUrls = CHAIN_CONFIGS[chainId as ChainId]?.rpcUrls ?? [];
  const urls = fromEnv ? [fromEnv, ...publicUrls] : publicUrls;
  return Array.from(new Set(urls.filter((url) => url.startsWith("https://"))));
}

/**
 * Settle with the promise, or reject if it takes longer than ms.
 * @param promise - Work to wait for
 * @param ms - Timeout in milliseconds
 * @param label - Label for the error message
 * @returns The promise's result
 */
async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
  });
  try {
    return await Promise.race([promise, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Read balances on one RPC endpoint. Any failed token read fails the whole
 * endpoint so a partial answer is never mistaken for an empty wallet.
 * @param url - RPC URL
 * @param chainId - Chain the endpoint serves
 * @param address - Wallet address
 * @param tokens - Tokens to read
 * @returns Balances keyed by token symbol
 */
async function readBalancesFromUrl(
  url: string,
  chainId: number,
  address: string,
  tokens: TokenConfig[],
): Promise<Record<string, number>> {
  const provider = new ethers.JsonRpcProvider(url, chainId, {
    staticNetwork: true,
    batchMaxCount: 10,
  });
  try {
    const entries = await Promise.all(
      tokens.map(async (token) => {
        if (token.isNative) {
          const raw = await provider.getBalance(address);
          return [token.symbol, Number(ethers.formatEther(raw))] as const;
        }
        const contract = new ethers.Contract(
          token.address,
          BALANCE_OF_ABI,
          provider,
        );
        const raw = await contract.balanceOf(address);
        return [
          token.symbol,
          Number(ethers.formatUnits(raw, token.decimals)),
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  } finally {
    provider.destroy?.();
  }
}

/**
 * Try each RPC endpoint in turn, each under a timeout.
 * @param urls - Endpoints in order of preference
 * @param chainId - Chain to read
 * @param address - Wallet address
 * @param tokens - Tokens to read
 * @returns Balances keyed by token symbol
 * @throws When every endpoint fails
 */
export function readBalancesFromCandidates(
  urls: string[],
  chainId: number,
  address: string,
  tokens: TokenConfig[],
): Promise<Record<string, number>> {
  // Chain the endpoints so each is tried only after the previous one fails.
  return urls.reduce<Promise<Record<string, number>>>(
    (previous, url) =>
      previous.catch(() =>
        withTimeout(
          readBalancesFromUrl(url, chainId, address, tokens),
          CHAIN_SCAN_TIMEOUT_MS,
          `Balance lookup on chain ${chainId}`,
        ),
      ),
    Promise.reject(new Error(`No RPC endpoint for chain ${chainId}`)),
  );
}

/**
 * Default reader: the chain's configured and public RPC endpoints.
 * @param chainId - Chain to read
 * @param address - Wallet address
 * @param tokens - Tokens to read
 * @returns Balances keyed by token symbol
 */
export const readChainBalances: ChainBalanceReader = (
  chainId,
  address,
  tokens,
) =>
  readBalancesFromCandidates(
    getRpcCandidates(chainId),
    chainId,
    address,
    tokens,
  );

/**
 * Turn raw balances into the donatable funds on a chain.
 * @param chainId - Chain the balances belong to
 * @param tokens - Donatable tokens on the chain (may include the native coin)
 * @param raw - Balances keyed by token symbol
 * @param prices - Prices in the display currency, keyed by CoinGecko id
 * @returns Donatable funds, or null when nothing is donatable
 */
export function summarizeChainFunds(
  chainId: number,
  tokens: TokenConfig[],
  raw: Record<string, number>,
  prices: Record<string, number>,
): ChainFunds | null {
  const nativeToken = tokens.find((token) => token.isNative);
  const nativeBalance = nativeToken ? (raw[nativeToken.symbol] ?? 0) : 0;
  const balances: FoundBalance[] = tokens
    .map((token) => ({
      token,
      displaySymbol: getDisplaySymbol(token),
      balance: raw[token.symbol] ?? 0,
    }))
    .filter(({ token, balance }) =>
      isDonatableBalance(token, balance, prices[token.coingeckoId]),
    )
    .sort(
      (a, b) =>
        b.balance * (prices[b.token.coingeckoId] ?? 0) -
        a.balance * (prices[a.token.coingeckoId] ?? 0),
    );
  if (balances.length === 0) return null;
  return {
    chainId,
    chainName: CHAIN_CONFIGS[chainId as ChainId]?.name ?? `Chain ${chainId}`,
    balances,
    hasGas: nativeBalance > 0,
  };
}

/** Options for scanning chains. */
export interface ScanOptions {
  address: string;
  chainIds: number[];
  supportedSymbols: string[] | null;
  prices: Record<string, number>;
  read?: ChainBalanceReader;
}

/**
 * Scan chains in parallel for donatable funds. Failures are collected rather
 * than thrown so one unreachable chain does not hide the others.
 * @param options - Address, chains, token filter, prices and an optional reader
 * @returns Funded chains and the chains that could not be checked
 */
export async function scanChainsForFunds({
  address,
  chainIds,
  supportedSymbols,
  prices,
  read = readChainBalances,
}: ScanOptions): Promise<FundsScanResult> {
  const results = await Promise.all(
    chainIds.map(async (chainId) => {
      const tokens = getDonatableTokens(chainId, supportedSymbols);
      if (tokens.length === 0) return { chainId, funds: null, failed: false };
      try {
        const raw = await read(chainId, address, tokens);
        return {
          chainId,
          funds: summarizeChainFunds(chainId, tokens, raw, prices),
          failed: false,
        };
      } catch (err) {
        Logger.warn("Balance scan failed for chain", {
          chainId,
          error: err instanceof Error ? err.message : String(err),
        });
        return { chainId, funds: null, failed: true };
      }
    }),
  );
  return {
    funded: results.flatMap((r) => (r.funds ? [r.funds] : [])),
    failedChainIds: results.filter((r) => r.failed).map((r) => r.chainId),
  };
}
