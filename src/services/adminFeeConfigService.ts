import {
  FEE_MONITORED_CONTRACTS,
  PLATFORM_FEE_BPS,
  PLATFORM_FEE_MAX_BPS,
  type MonitoredFeeContract,
  type TimelockOpsRecord,
} from "@/config/platformFee";

/** 4-byte selector for `platformFeeRate() view returns (uint256)`. */
export const PLATFORM_FEE_RATE_SELECTOR = "0xeeca08f0";

/** 4-byte selector for `MAX_FEE_RATE() view returns (uint256)`. */
export const MAX_FEE_RATE_SELECTOR = "0x92f6576e";

/** Event topic0 for `PlatformFeeRateUpdated(uint256 oldRate, uint256 newRate)`. */
export const PLATFORM_FEE_UPDATED_TOPIC =
  "0xa82b850e6100ae23c7e82adbdcf4da8a3740c1540a6241792521a80179a892dc";

/** Default in-memory cache TTL for read-only on-chain fee snapshots (60s). */
const CACHE_TTL_MS = 60_000;

/** Default per-RPC timeout in milliseconds. */
const DEFAULT_RPC_TIMEOUT_MS = 8_000;

export type FeeReadSource = "on-chain" | "config";

export type FeeMatchStatus = "match" | "mismatch" | "error";

export interface OnChainFeeChangeEvent {
  chainKey: MonitoredFeeContract["chainKey"];
  chainName: string;
  blockNumber: number;
  transactionHash: string;
  oldRateBps: number;
  newRateBps: number;
}

export interface ChainFeeStatus {
  chainKey: MonitoredFeeContract["chainKey"];
  chainId: number;
  chainName: string;
  contractName: MonitoredFeeContract["contractName"];
  proxyAddress: string;
  timelockAddress: string;
  proposerAddress: string;
  executorAddress: string;
  timelockDelaySeconds: number;
  blockExplorerUrl: string;
  /** Recorded single-source-of-truth rate in bps (`PLATFORM_FEE_BPS`). */
  recordedFeeBps: number;
  /** Live on-chain rate in bps, or `null` when all RPC endpoints failed. */
  effectiveFeeBps: number | null;
  /** On-chain `MAX_FEE_RATE()` in bps, falling back to `PLATFORM_FEE_MAX_BPS` when unavailable. */
  maxFeeBps: number;
  /** `"on-chain"` when `platformFeeRate()` succeeded, `"config"` on RPC fallback. */
  source: FeeReadSource;
  /** `"match"`, `"mismatch"`, or `"error"` (never hides mismatch or RPC failure). */
  status: FeeMatchStatus;
  /** Block number at the time of the on-chain read, or `null` on RPC failure. */
  blockNumber: number | null;
  /** ISO-8601 UTC timestamp when this entry was checked. */
  checkedAt: string;
  /** RPC endpoint that answered, if any. */
  rpcUrlUsed: string | null;
  /** Diagnostic error string when RPC reads failed. */
  rpcError: string | null;
  /** Decoded on-chain `PlatformFeeRateUpdated` events if queryable. */
  onChainEvents: OnChainFeeChangeEvent[];
  /** Status of the `eth_getLogs` query for this chain. */
  eventsStatus: "loaded" | "unavailable";
  /** Reason when `eventsStatus === "unavailable"`. */
  eventsNote: string | null;
  /** Timelock ops history from `deployments/upgrade-ops-<chain>.json`. */
  opsHistory: TimelockOpsRecord[];
}

export interface FeeConfigSnapshot {
  recordedFeeBps: number;
  maxFeeBps: number;
  chains: ChainFeeStatus[];
  fetchedAt: string;
  hasMismatch: boolean;
  hasError: boolean;
}

export interface FetchFeeOptions {
  /** Bypass the 60-second in-memory cache. */
  forceRefresh?: boolean;
  /** Custom fetch implementation for unit testing. */
  fetchImpl?: typeof fetch;
  /** Per-request timeout in ms. */
  timeoutMs?: number;
  /** Override monitored contracts list (primarily for tests). */
  contracts?: readonly MonitoredFeeContract[];
}

interface JsonRpcResponse {
  result?: unknown;
  error?: { code?: number; message?: string };
}

interface RawRpcLog {
  blockNumber?: string;
  transactionHash?: string;
  data?: string;
}

let cachedSnapshot: { data: FeeConfigSnapshot; expiresAt: number } | null =
  null;

/** Clears the in-memory fee snapshot cache (used by tests and manual refresh). */
export function clearFeeConfigCache(): void {
  cachedSnapshot = null;
}

/**
 * Parses a hex-encoded uint256 string (e.g. `"0x...0064"`) into a safe JS number.
 * Throws if the value is malformed or exceeds `Number.MAX_SAFE_INTEGER`.
 */
export function parseHexUint(hex: unknown): number {
  if (typeof hex !== "string" || !/^0x[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(`Invalid hex uint response: ${String(hex)}`);
  }
  const big = BigInt(hex);
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`Hex uint exceeds safe integer range: ${hex}`);
  }
  return Number(big);
}

/**
 * Decodes a `PlatformFeeRateUpdated(uint256 oldRate, uint256 newRate)` log's
 * non-indexed 64-byte `data` payload into `{ oldRateBps, newRateBps }`.
 */
export function decodeFeeUpdatedLogData(data: string): {
  oldRateBps: number;
  newRateBps: number;
} {
  const clean = data.startsWith("0x") ? data.slice(2) : data;
  if (clean.length < 128 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error(`Malformed PlatformFeeRateUpdated log data: ${data}`);
  }
  const oldRateBps = parseHexUint(`0x${clean.slice(0, 64)}`);
  const newRateBps = parseHexUint(`0x${clean.slice(64, 128)}`);
  return { oldRateBps, newRateBps };
}

/** Executes a single read-only JSON-RPC POST request with timeout. */
async function rpcCall(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }
    const payload = (await response.json()) as JsonRpcResponse;
    if (payload.error) {
      throw new Error(
        payload.error.message || `RPC error ${payload.error.code ?? "unknown"}`,
      );
    }
    return payload.result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads `platformFeeRate()`, `MAX_FEE_RATE()`, block number, and optional
 * `PlatformFeeRateUpdated` event logs for a single monitored contract.
 */
export async function fetchChainFeeStatus(
  contract: MonitoredFeeContract,
  options: Pick<FetchFeeOptions, "fetchImpl" | "timeoutMs"> = {},
): Promise<ChainFeeStatus> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const checkedAt = new Date().toISOString();

  let lastError = "No RPC URLs configured";

  for (const rpcUrl of contract.rpcUrls) {
    try {
      const [blockHex, feeHex] = await Promise.all([
        rpcCall(rpcUrl, "eth_blockNumber", [], fetchImpl, timeoutMs),
        rpcCall(
          rpcUrl,
          "eth_call",
          [
            { to: contract.proxyAddress, data: PLATFORM_FEE_RATE_SELECTOR },
            "latest",
          ],
          fetchImpl,
          timeoutMs,
        ),
      ]);

      const blockNumber = parseHexUint(blockHex);
      const effectiveFeeBps = parseHexUint(feeHex);

      // Optional MAX_FEE_RATE() read — fall back to documented constant if unavailable.
      let maxFeeBps = PLATFORM_FEE_MAX_BPS;
      try {
        const maxHex = await rpcCall(
          rpcUrl,
          "eth_call",
          [
            { to: contract.proxyAddress, data: MAX_FEE_RATE_SELECTOR },
            "latest",
          ],
          fetchImpl,
          timeoutMs,
        );
        maxFeeBps = parseHexUint(maxHex);
      } catch {
        maxFeeBps = PLATFORM_FEE_MAX_BPS;
      }

      // Optional historical PlatformFeeRateUpdated event query.
      // Public RPCs often cap eth_getLogs block ranges; report that honestly.
      let onChainEvents: OnChainFeeChangeEvent[] = [];
      let eventsStatus: "loaded" | "unavailable" = "loaded";
      let eventsNote: string | null = null;
      try {
        const rawLogs = (await rpcCall(
          rpcUrl,
          "eth_getLogs",
          [
            {
              address: contract.proxyAddress,
              topics: [PLATFORM_FEE_UPDATED_TOPIC],
              fromBlock: "0x0",
              toBlock: "latest",
            },
          ],
          fetchImpl,
          timeoutMs,
        )) as RawRpcLog[];

        if (Array.isArray(rawLogs)) {
          onChainEvents = rawLogs
            .filter(
              (log): log is Required<RawRpcLog> =>
                typeof log.data === "string" &&
                typeof log.blockNumber === "string" &&
                typeof log.transactionHash === "string",
            )
            .map((log) => {
              const { oldRateBps, newRateBps } = decodeFeeUpdatedLogData(
                log.data,
              );
              return {
                chainKey: contract.chainKey,
                chainName: contract.chainName,
                blockNumber: parseHexUint(log.blockNumber),
                transactionHash: log.transactionHash,
                oldRateBps,
                newRateBps,
              };
            });
        }
      } catch (logErr) {
        eventsStatus = "unavailable";
        eventsNote =
          logErr instanceof Error ? logErr.message : "Event log query failed";
      }

      const status: FeeMatchStatus =
        effectiveFeeBps === PLATFORM_FEE_BPS ? "match" : "mismatch";

      return {
        chainKey: contract.chainKey,
        chainId: contract.chainId,
        chainName: contract.chainName,
        contractName: contract.contractName,
        proxyAddress: contract.proxyAddress,
        timelockAddress: contract.timelockAddress,
        proposerAddress: contract.proposerAddress,
        executorAddress: contract.executorAddress,
        timelockDelaySeconds: contract.timelockDelaySeconds,
        blockExplorerUrl: contract.blockExplorerUrl,
        recordedFeeBps: PLATFORM_FEE_BPS,
        effectiveFeeBps,
        maxFeeBps,
        source: "on-chain",
        status,
        blockNumber,
        checkedAt,
        rpcUrlUsed: rpcUrl,
        rpcError: null,
        onChainEvents,
        eventsStatus,
        eventsNote,
        opsHistory: contract.opsHistory,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    chainKey: contract.chainKey,
    chainId: contract.chainId,
    chainName: contract.chainName,
    contractName: contract.contractName,
    proxyAddress: contract.proxyAddress,
    timelockAddress: contract.timelockAddress,
    proposerAddress: contract.proposerAddress,
    executorAddress: contract.executorAddress,
    timelockDelaySeconds: contract.timelockDelaySeconds,
    blockExplorerUrl: contract.blockExplorerUrl,
    recordedFeeBps: PLATFORM_FEE_BPS,
    effectiveFeeBps: null,
    maxFeeBps: PLATFORM_FEE_MAX_BPS,
    source: "config",
    status: "error",
    blockNumber: null,
    checkedAt,
    rpcUrlUsed: null,
    rpcError: lastError,
    onChainEvents: [],
    eventsStatus: "unavailable",
    eventsNote: lastError,
    opsHistory: contract.opsHistory,
  };
}

/**
 * Reads the effective on-chain platform fee across all monitored chains and
 * compares each against `PLATFORM_FEE_BPS`. Uses a 60-second in-memory cache
 * unless `forceRefresh` is true or custom `contracts`/`fetchImpl` are supplied.
 */
export async function fetchAllChainFeeStatuses(
  options: FetchFeeOptions = {},
): Promise<FeeConfigSnapshot> {
  const useCache =
    !options.forceRefresh && !options.fetchImpl && !options.contracts;

  if (useCache && cachedSnapshot && Date.now() < cachedSnapshot.expiresAt) {
    return cachedSnapshot.data;
  }

  const targets = options.contracts ?? FEE_MONITORED_CONTRACTS;
  const chains = await Promise.all(
    targets.map((contract) =>
      fetchChainFeeStatus(contract, {
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
      }),
    ),
  );

  const snapshot: FeeConfigSnapshot = {
    recordedFeeBps: PLATFORM_FEE_BPS,
    maxFeeBps: PLATFORM_FEE_MAX_BPS,
    chains,
    fetchedAt: new Date().toISOString(),
    hasMismatch: chains.some((c) => c.status === "mismatch"),
    hasError: chains.some((c) => c.status === "error"),
  };

  if (useCache) {
    cachedSnapshot = { data: snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
  }

  return snapshot;
}
