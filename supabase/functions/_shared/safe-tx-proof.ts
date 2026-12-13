/**
 * Transaction-based proof that a charity controls a Safe.
 *
 * The Safe{Wallet} phone app refuses every message-signing method over
 * WalletConnect and only accepts transactions. A Safe that is only used from
 * the phone app proves control instead by executing a zero-value transaction
 * whose calldata is a one-time challenge issued by request-nonce. Executing a
 * Safe transaction needs the Safe's full owner threshold, so (unlike one
 * owner's signature) it is proof of control (MVP-CHR-07).
 *
 * This file holds the pure helpers (no Deno imports, so Jest can test it).
 * The on-chain check lives in safe-tx-proof-verify.ts.
 */

import { SAFE_TX_SERVICE_BASE_URL, utf8ToHex } from "./designation-chains.ts";

/**
 * Where the proof transaction is sent. Derived as the last 20 bytes of
 * keccak256("give-protocol:wallet-designation-proof:v1"): no one holds its key
 * and it has no code, so a zero-value call to it always succeeds and moves
 * nothing.
 */
export const SAFE_TX_PROOF_TARGET =
  "0xb2d1c44CE4bcF6067B3fFeBe49cE3Dc78b38e232";

/** Prefix for the audit "signature" recorded when a transaction proved control. */
export const SAFE_TX_PROOF_SIGNATURE_PREFIX = "safe-tx:";

/** Safe event ExecutionSuccess(bytes32 txHash, uint256 payment). */
export const SAFE_EXECUTION_SUCCESS_TOPIC =
  "0x442e715f626346e8c54381002da614f62bee8d27386535b2521ec8540898556e";

/** Safe Client Gateway: public, keyless, used by the Safe apps themselves. */
export const SAFE_CLIENT_GATEWAY_BASE_URL = "https://safe-client.safe.global";

/** Safe Transaction Service network short names (EIP-3770). */
const SAFE_TX_SERVICE_SHORT_NAMES: Readonly<Record<number, string>> = {
  1: "eth",
  10: "oeth",
  137: "pol",
  8453: "base",
  42161: "arb1",
  43114: "avax",
  84532: "basesep",
};

/** Inputs that bind a proof transaction to one designation attempt. */
export interface SafeTxProofInput {
  charityProfileId: string;
  candidateAddress: string;
  chainId: number;
  nonce: string;
}

/**
 * The challenge text carried in the proof transaction's calldata. It is
 * public on-chain forever, so it holds no personal data (no email, no name).
 * @param input - Profile, Safe, chain and nonce of this attempt
 * @returns The challenge text
 */
export function buildSafeTxProofText(input: SafeTxProofInput): string {
  return [
    "Give Protocol: designate official charity wallet",
    `Charity: ${input.charityProfileId}`,
    `Wallet: ${input.candidateAddress}`,
    `Chain: ${input.chainId}`,
    `Nonce: ${input.nonce}`,
  ].join("\n");
}

/** The transaction the Safe must execute. */
export interface SafeTxProofCall {
  to: string;
  value: "0x0";
  data: string;
}

/**
 * The zero-value call the Safe must execute to prove control.
 * @param input - Profile, Safe, chain and nonce of this attempt
 * @returns to / value / data for eth_sendTransaction
 */
export function buildSafeTxProofCall(input: SafeTxProofInput): SafeTxProofCall {
  return {
    to: SAFE_TX_PROOF_TARGET,
    value: "0x0",
    data: utf8ToHex(buildSafeTxProofText(input)),
  };
}

/**
 * Whether a value is a 32-byte hex hash.
 * @param value - Anything
 * @returns True for 0x + 64 hex characters
 */
export function isHash32(value: unknown): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value);
}

/**
 * Audit "signature" stored once a transaction proved control.
 * @param ethTxHash - Hash of the transaction that executed the proof
 * @returns e.g. "safe-tx:0xabc…"
 */
export function safeTxProofSignature(ethTxHash: string): string {
  return `${SAFE_TX_PROOF_SIGNATURE_PREFIX}${ethTxHash.toLowerCase()}`;
}

/** An executed Safe transaction, with every field its hash covers. */
export interface SafeTxExecution {
  safeTxHash: string;
  transactionHash: string;
  to: string;
  value: string;
  data: string;
  operation: number;
  safeTxGas: string;
  baseGas: string;
  gasPrice: string;
  gasToken: string;
  refundReceiver: string;
  nonce: string;
}

/**
 * Whether an executed Safe transaction is the proof call for this attempt.
 * @param exec - The execution
 * @param expectedData - Calldata from buildSafeTxProofCall
 * @returns True when target, value, operation and calldata all match
 */
export function matchesSafeTxProof(
  exec: Pick<SafeTxExecution, "to" | "value" | "data" | "operation">,
  expectedData: string,
): boolean {
  return (
    exec.to.toLowerCase() === SAFE_TX_PROOF_TARGET.toLowerCase() &&
    BigInt(exec.value || "0") === 0n &&
    exec.operation === 0 &&
    (exec.data ?? "0x").toLowerCase() === expectedData.toLowerCase()
  );
}

/**
 * Transaction Service URL for one Safe transaction.
 * @param chainId - EVM chain id
 * @param safeTxHash - Safe transaction hash
 * @returns The URL, or null when Safe runs no service for that chain
 */
export function safeServiceTxUrl(
  chainId: number,
  safeTxHash: string,
): string | null {
  const shortName = SAFE_TX_SERVICE_SHORT_NAMES[chainId];
  if (!shortName) return null;
  return `${SAFE_TX_SERVICE_BASE_URL}/${shortName}/api/v1/multisig-transactions/${safeTxHash}/`;
}

/**
 * Transaction Service URL listing a Safe's executed transactions to the
 * proof target, newest first.
 * @param chainId - EVM chain id
 * @param safeAddress - Checksummed Safe address
 * @returns The URL, or null when Safe runs no service for that chain
 */
export function safeServiceProofListUrl(
  chainId: number,
  safeAddress: string,
): string | null {
  const shortName = SAFE_TX_SERVICE_SHORT_NAMES[chainId];
  if (!shortName) return null;
  return `${SAFE_TX_SERVICE_BASE_URL}/${shortName}/api/v1/safes/${safeAddress}/multisig-transactions/?to=${SAFE_TX_PROOF_TARGET}&executed=true&ordering=-nonce&limit=20`;
}

/**
 * Client Gateway URL for one Safe transaction (no API key needed).
 * @param chainId - EVM chain id
 * @param safeTxHash - Safe transaction hash
 * @returns The URL
 */
export function safeClientGatewayTxUrl(
  chainId: number,
  safeTxHash: string,
): string {
  return `${SAFE_CLIENT_GATEWAY_BASE_URL}/v1/chains/${chainId}/transactions/${safeTxHash}`;
}

/**
 * Reads a field as a string.
 * @param value - String, number or bigint field
 * @returns The string, or null for anything else
 */
function str(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint") {
    return String(value);
  }
  return null;
}

/**
 * Reads an address field: a string, or a Client Gateway { value } object.
 * @param value - The field
 * @returns The address, or null
 */
function addr(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null) {
    return str((value as { value?: unknown }).value);
  }
  return null;
}

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/**
 * Reads one Transaction Service multisig transaction. Only executed,
 * successful transactions are returned.
 * @param raw - JSON from the service
 * @returns The execution, or null
 */
export function parseServiceMultisigTx(raw: unknown): SafeTxExecution | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.isExecuted !== true || r.isSuccessful === false) return null;
  const safeTxHash = str(r.safeTxHash);
  const transactionHash = str(r.transactionHash);
  const to = str(r.to);
  if (!isHash32(safeTxHash) || !isHash32(transactionHash) || !to) return null;
  return {
    safeTxHash,
    transactionHash,
    to,
    value: str(r.value) ?? "0",
    data: str(r.data) ?? "0x",
    operation: Number(r.operation ?? 0),
    safeTxGas: str(r.safeTxGas) ?? "0",
    baseGas: str(r.baseGas) ?? "0",
    gasPrice: str(r.gasPrice) ?? "0",
    gasToken: str(r.gasToken) ?? ZERO_ADDRESS,
    refundReceiver: str(r.refundReceiver) ?? ZERO_ADDRESS,
    nonce: str(r.nonce) ?? "0",
  };
}

/**
 * Reads one Client Gateway transaction. Only executed, successful
 * transactions are returned.
 * @param raw - JSON from the gateway
 * @returns The execution, or null
 */
export function parseClientGatewayTx(raw: unknown): SafeTxExecution | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (r.txStatus !== "SUCCESS") return null;
  const transactionHash = str(r.txHash);
  const txData = (r.txData ?? {}) as Record<string, unknown>;
  const info = (r.detailedExecutionInfo ?? {}) as Record<string, unknown>;
  const safeTxHash = str(info.safeTxHash);
  const to = addr(txData.to);
  if (!isHash32(safeTxHash) || !isHash32(transactionHash) || !to) return null;
  return {
    safeTxHash,
    transactionHash,
    to,
    value: str(txData.value) ?? "0",
    data: str(txData.hexData) ?? "0x",
    operation: Number(txData.operation ?? 0),
    safeTxGas: str(info.safeTxGas) ?? "0",
    baseGas: str(info.baseGas) ?? "0",
    gasPrice: str(info.gasPrice) ?? "0",
    gasToken: addr(info.gasToken) ?? ZERO_ADDRESS,
    refundReceiver: addr(info.refundReceiver) ?? ZERO_ADDRESS,
    nonce: str(info.nonce) ?? "0",
  };
}

/** A receipt log, as JSON-RPC returns it. */
export interface ReceiptLog {
  address: string;
  topics: readonly string[];
  data: string;
}

/**
 * safeTxHash carried by one ExecutionSuccess log. Safe 1.4.1 and later index
 * txHash (it is topics[1]); earlier versions put it in the first data word.
 * @param log - An ExecutionSuccess log
 * @returns Lowercase safeTxHash, or null when the log is malformed
 */
function executionSuccessHash(log: ReceiptLog): string | null {
  if (log.topics.length >= 2) return log.topics[1].toLowerCase();
  if (log.data.length >= 130) return `0x${log.data.slice(2, 66).toLowerCase()}`;
  return null;
}

/**
 * Safe transaction hashes the Safe reported as executed successfully in a
 * receipt (ExecutionSuccess logs emitted by the Safe itself).
 * @param logs - Receipt logs
 * @param safeAddress - The Safe
 * @returns Lowercase safeTxHashes
 */
export function executedSafeTxHashes(
  logs: readonly ReceiptLog[],
  safeAddress: string,
): string[] {
  const safe = safeAddress.toLowerCase();
  const hashes: string[] = [];
  for (const log of logs) {
    if (log.address.toLowerCase() !== safe) continue;
    if (log.topics[0]?.toLowerCase() !== SAFE_EXECUTION_SUCCESS_TOPIC) continue;
    const hash = executionSuccessHash(log);
    if (hash) hashes.push(hash);
  }
  return hashes;
}
