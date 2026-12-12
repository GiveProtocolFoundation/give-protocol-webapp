/**
 * Works out whether a connected wallet is a smart-contract wallet (Safe).
 *
 * The code is read from the chain's own RPC endpoints first. Asking the
 * connected wallet for it is unreliable for a Safe connected over
 * WalletConnect: the request can go unanswered, which used to leave the
 * designation dialog stuck on "Preparing message".
 */

import { ethers } from "ethers";
import { getRpcCandidates } from "@/services/walletFundsScanner";
import { isContractWalletCode } from "@/utils/safeDesignation";

/** What the wallet turned out to be; "unknown" when no read succeeded. */
export type WalletKind = "contract" | "eoa" | "unknown";

/** Reads the bytecode at the wallet address from one source. */
export type CodeReader = () => Promise<string>;

/** How long one source may take before the next one is tried. */
export const CODE_READ_TIMEOUT_MS = 6000;

/**
 * Settle with the promise, or reject once ms have passed.
 * @param promise - Work to wait for
 * @param ms - Timeout in milliseconds
 * @returns The promise's result
 */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Code read timed out")), ms);
  });
  try {
    return await Promise.race([promise, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Tries each source in order and classifies the first code that comes back.
 * @param readers - Code sources, most reliable first
 * @param timeoutMs - Time allowed per source
 * @returns The wallet kind, or "unknown" when every source failed
 */
export async function classifyWalletCode(
  readers: readonly CodeReader[],
  timeoutMs: number = CODE_READ_TIMEOUT_MS,
): Promise<WalletKind> {
  for (const read of readers) {
    try {
      const code = await withTimeout(read(), timeoutMs);
      return isContractWalletCode(code) ? "contract" : "eoa";
    } catch {
      // Try the next source.
    }
  }
  return "unknown";
}

/**
 * Reads the wallet's code from the chain's RPC endpoints, then from the
 * connected wallet as a last resort.
 * @param chainId - Chain the wallet is connected on, if known
 * @param address - Connected account
 * @param walletProvider - The connected wallet's provider, if any
 * @returns The wallet kind
 */
export async function readWalletKind(
  chainId: number | null,
  address: string,
  walletProvider?: { getCode: (_address: string) => Promise<string> } | null,
): Promise<WalletKind> {
  const readers: CodeReader[] = [];
  if (chainId !== null) {
    for (const url of getRpcCandidates(chainId)) {
      readers.push(() =>
        new ethers.JsonRpcProvider(url, chainId, {
          staticNetwork: true,
        }).getCode(address),
      );
    }
  }
  if (walletProvider) {
    readers.push(() => walletProvider.getCode(address));
  }
  return classifyWalletCode(readers);
}
