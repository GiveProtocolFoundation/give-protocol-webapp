/**
 * On-chain check of a Safe's proof-of-control transaction (see
 * safe-tx-proof.ts). Shared by wallet-designation-submit and
 * wallet-designation-recheck.
 *
 * Safe's APIs are only used to find the transaction. What counts is the
 * chain: the transaction receipt must show the Safe itself emitting
 * ExecutionSuccess for a Safe transaction whose fields are exactly the proof
 * call (target, zero value, plain call, challenge calldata).
 */

import { ethers } from "https://esm.sh/ethers@6.9.0";
import { providerForChain } from "./contract-signature.ts";
import {
  executedSafeTxHashes,
  isHash32,
  matchesSafeTxProof,
  parseClientGatewayTx,
  parseServiceMultisigTx,
  safeClientGatewayTxUrl,
  safeServiceProofListUrl,
  safeServiceTxUrl,
  type ReceiptLog,
  type SafeTxExecution,
} from "./safe-tx-proof.ts";

const SAFE_ABI = [
  "function getTransactionHash(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, uint256 _nonce) view returns (bytes32)",
  "function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool)",
];
const safeInterface = new ethers.Interface(SAFE_ABI);
const FETCH_TIMEOUT_MS = 8_000;

/**
 * GETs JSON, or null on any failure.
 * @param url - URL
 * @param headers - Extra headers
 * @returns Parsed JSON, or null
 */
async function getJson(
  url: string,
  headers: Record<string, string> = {},
): Promise<unknown> {
  try {
    const resp = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!resp.ok) {
      console.warn(`Safe API ${resp.status} for ${url}`);
      return null;
    }
    return await resp.json();
  } catch (err) {
    console.warn(`Safe API lookup failed for ${url}:`, err);
    return null;
  }
}

/**
 * Finds executed Safe transactions that may be the proof: by safeTxHash when
 * the wallet returned one (Transaction Service with SAFE_API_KEY, then the
 * keyless Client Gateway), otherwise the Safe's recent transactions to the
 * proof target (Transaction Service, needs SAFE_API_KEY).
 * @param safeAddress - The Safe
 * @param chainId - Chain the Safe lives on
 * @param safeTxHash - Safe transaction hash the wallet returned, if known
 * @returns Candidate executions, still to be checked on-chain
 */
async function findExecutions(
  safeAddress: string,
  chainId: number,
  safeTxHash: string | null,
): Promise<SafeTxExecution[]> {
  const apiKey = Deno.env.get("SAFE_API_KEY");
  const auth: Record<string, string> = apiKey
    ? { Authorization: `Bearer ${apiKey}` }
    : {};
  const found: SafeTxExecution[] = [];

  if (safeTxHash) {
    const serviceUrl = apiKey ? safeServiceTxUrl(chainId, safeTxHash) : null;
    const fromService = serviceUrl
      ? parseServiceMultisigTx(await getJson(serviceUrl, auth))
      : null;
    if (fromService) return [fromService];
    const fromGateway = parseClientGatewayTx(
      await getJson(safeClientGatewayTxUrl(chainId, safeTxHash)),
    );
    if (fromGateway) found.push(fromGateway);
  }

  if (found.length === 0 && apiKey) {
    const listUrl = safeServiceProofListUrl(
      chainId,
      ethers.getAddress(safeAddress),
    );
    const body = listUrl
      ? ((await getJson(listUrl, auth)) as { results?: unknown[] } | null)
      : null;
    for (const raw of body?.results ?? []) {
      const exec = parseServiceMultisigTx(raw);
      if (exec) found.push(exec);
    }
  }
  return found;
}

/**
 * Copies the fields of a receipt log that the proof check reads.
 * @param log - Log from ethers
 * @returns Plain log
 */
function toReceiptLog(log: ethers.Log): ReceiptLog {
  return { address: log.address, topics: log.topics, data: log.data };
}

/**
 * Reads a transaction receipt's logs.
 * @param provider - Chain provider
 * @param txHash - Chain transaction hash
 * @returns The logs, or null when the transaction failed or is missing
 */
async function successfulReceiptLogs(
  provider: ethers.JsonRpcProvider,
  txHash: string,
): Promise<ReceiptLog[] | null> {
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt || receipt.status !== 1) return null;
  return receipt.logs.map(toReceiptLog);
}

/**
 * Checks one execution found through Safe's APIs: recomputes its safeTxHash
 * on the Safe contract and requires the Safe's ExecutionSuccess for it in the
 * receipt of the transaction that carried it.
 * @param provider - Chain provider
 * @param safeAddress - The Safe
 * @param exec - Execution found through Safe's APIs
 * @returns Whether the chain confirms it
 */
async function verifyExecution(
  provider: ethers.JsonRpcProvider,
  safeAddress: string,
  exec: SafeTxExecution,
): Promise<boolean> {
  const safe = new ethers.Contract(safeAddress, SAFE_ABI, provider);
  const computed: string = await safe.getTransactionHash(
    exec.to,
    exec.value,
    exec.data,
    exec.operation,
    exec.safeTxGas,
    exec.baseGas,
    exec.gasPrice,
    exec.gasToken,
    exec.refundReceiver,
    exec.nonce,
  );
  const logs = await successfulReceiptLogs(provider, exec.transactionHash);
  if (!logs) return false;
  return executedSafeTxHashes(logs, safeAddress).includes(
    computed.toLowerCase(),
  );
}

/**
 * Checks a transaction hash the charity gave us: it must call execTransaction
 * on the Safe directly with the proof call, and the Safe must report the
 * execution as successful. (One execTransaction emits exactly one execution
 * event, and the proof target has no code to emit others.)
 * @param provider - Chain provider
 * @param safeAddress - The Safe
 * @param txHash - Chain transaction hash
 * @param expectedData - Calldata from buildSafeTxProofCall
 * @returns Whether it executed the proof call successfully
 */
async function verifyDirectExecution(
  provider: ethers.JsonRpcProvider,
  safeAddress: string,
  txHash: string,
  expectedData: string,
): Promise<boolean> {
  const tx = await provider.getTransaction(txHash);
  if (!tx?.to || tx.to.toLowerCase() !== safeAddress.toLowerCase()) {
    return false;
  }
  let parsed: ethers.TransactionDescription | null = null;
  try {
    parsed = safeInterface.parseTransaction({ data: tx.data });
  } catch {
    return false;
  }
  if (parsed?.name !== "execTransaction") return false;
  const call = {
    to: String(parsed.args[0]),
    value: String(parsed.args[1]),
    data: String(parsed.args[2]),
    operation: Number(parsed.args[3]),
  };
  if (!matchesSafeTxProof(call, expectedData)) return false;
  const logs = await successfulReceiptLogs(provider, txHash);
  return Boolean(logs && executedSafeTxHashes(logs, safeAddress).length > 0);
}

/**
 * Looks for the Safe's executed proof transaction and checks it on-chain.
 * @param args.safeAddress - The Safe being designated
 * @param args.chainId - Chain the Safe lives on
 * @param args.expectedData - Calldata from buildSafeTxProofCall
 * @param args.safeTxHash - Safe transaction hash the wallet returned, if known
 * @param args.txHash - Chain transaction hash the charity gave, if any
 * @returns Hash of the chain transaction that proved control, or null
 */
export async function verifySafeTxProof(args: {
  safeAddress: string;
  chainId: number;
  expectedData: string;
  safeTxHash?: string | null;
  txHash?: string | null;
}): Promise<string | null> {
  const provider = providerForChain(args.chainId);
  if (!provider) return null;

  if (isHash32(args.txHash)) {
    try {
      if (
        await verifyDirectExecution(
          provider,
          args.safeAddress,
          args.txHash,
          args.expectedData,
        )
      ) {
        return args.txHash;
      }
    } catch (err) {
      console.warn("Direct proof transaction check failed:", err);
    }
  }

  const executions = await findExecutions(
    args.safeAddress,
    args.chainId,
    isHash32(args.safeTxHash) ? args.safeTxHash : null,
  );
  for (const exec of executions) {
    if (!matchesSafeTxProof(exec, args.expectedData)) continue;
    try {
      if (await verifyExecution(provider, args.safeAddress, exec)) {
        return exec.transactionHash;
      }
    } catch (err) {
      console.warn("Proof transaction check failed:", err);
    }
  }
  return null;
}
