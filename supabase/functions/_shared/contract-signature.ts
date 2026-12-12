/**
 * EIP-1271 checks for smart-contract charity wallets (Safe and similar),
 * on the chain the wallet lives on.
 *
 * Shared by wallet-designation-submit and wallet-designation-recheck.
 */

import { ethers } from "https://esm.sh/ethers@6.9.0";
import {
  designationRpcUrl,
  findPreparedSafeSignature,
  isContractWalletCode,
  safeMessagesUrl,
  type SafeServiceMessage,
} from "./designation-chains.ts";

const EIP_1271_MAGIC_VALUE = "0x1626ba7e";
const ISVALIDSIGNATURE_ABI = [
  "function isValidSignature(bytes32 _hash, bytes _signature) view returns (bytes4)",
];

/**
 * Reads a function secret.
 * @param name - Variable name
 * @returns Its value, if set
 */
function getEnv(name: string): string | undefined {
  return Deno.env.get(name) ?? undefined;
}

/**
 * JSON-RPC provider for a chain.
 * @param chainId - EVM chain id
 * @returns Provider, or null for an unknown chain
 */
export function providerForChain(chainId: number): ethers.JsonRpcProvider | null {
  const url = designationRpcUrl(chainId, getEnv);
  if (!url) return null;
  return new ethers.JsonRpcProvider(url, chainId, { staticNetwork: true });
}

/**
 * Whether an address holds contract-wallet code on a chain.
 * @param address - Candidate wallet
 * @param chainId - EVM chain id
 * @returns True for a contract wallet
 */
export async function isContractWallet(
  address: string,
  chainId: number,
): Promise<boolean> {
  const provider = providerForChain(chainId);
  if (!provider) throw new Error(`No RPC configured for chain ${chainId}`);
  return isContractWalletCode(await provider.getCode(address));
}

/**
 * Calls isValidSignature on the wallet contract.
 * @returns true when the wallet accepts the signature, false when it does
 *   not, and null when the call reverted (a Safe reverts while it has not
 *   collected enough owner signatures).
 */
export async function verifyContractSignature(
  contractAddress: string,
  chainId: number,
  messageHash: string,
  signature: string,
): Promise<boolean | null> {
  const provider = providerForChain(chainId);
  if (!provider) return null;
  try {
    const contract = new ethers.Contract(
      contractAddress,
      ISVALIDSIGNATURE_ABI,
      provider,
    );
    const result: string = await contract.isValidSignature(
      messageHash,
      signature,
    );
    return result.toLowerCase() === EIP_1271_MAGIC_VALUE;
  } catch (err) {
    console.warn("isValidSignature reverted (likely pending Safe threshold):", err);
    return null;
  }
}

/**
 * Looks up the combined owner signature for a designation message that a
 * Safe's owners approved off-chain in Safe{Wallet}. Needs the SAFE_API_KEY
 * function secret (https://developer.safe.global); returns null without it.
 * @param safeAddress - The Safe
 * @param chainId - Chain the Safe lives on
 * @param message - The exact designation message
 * @returns Candidate signature, to be checked on-chain by the caller
 */
export async function fetchSafePreparedSignature(
  safeAddress: string,
  chainId: number,
  message: string,
): Promise<string | null> {
  const apiKey = getEnv("SAFE_API_KEY");
  if (!apiKey) return null;
  const url = safeMessagesUrl(chainId, ethers.getAddress(safeAddress));
  if (!url) return null;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    });
    if (!resp.ok) {
      console.warn(`Safe Transaction Service returned ${resp.status}`);
      return null;
    }
    const body = (await resp.json()) as { results?: SafeServiceMessage[] };
    return findPreparedSafeSignature(body.results ?? [], message);
  } catch (err) {
    console.warn("Safe Transaction Service lookup failed:", err);
    return null;
  }
}

/**
 * Tries every way a Safe can have approved the designation message:
 * the signature we stored, an on-chain approval (signMessage on the Safe,
 * checked with an empty signature), and the off-chain signature collected in
 * Safe{Wallet}. Each candidate must pass isValidSignature.
 * @returns The signature that verified, or null when none does yet
 */
export async function findValidContractSignature(args: {
  contractAddress: string;
  chainId: number;
  message: string;
  messageHash: string;
  candidates: string[];
}): Promise<string | null> {
  const tried = new Set<string>();
  const tryOne = async (sig: string | null): Promise<string | null> => {
    if (sig === null || tried.has(sig)) return null;
    tried.add(sig);
    const ok = await verifyContractSignature(
      args.contractAddress,
      args.chainId,
      args.messageHash,
      sig,
    );
    return ok === true ? sig : null;
  };

  for (const sig of [...args.candidates, "0x"]) {
    const found = await tryOne(sig);
    if (found) return found;
  }
  return tryOne(
    await fetchSafePreparedSignature(
      args.contractAddress,
      args.chainId,
      args.message,
    ),
  );
}
