/**
 * Reads why a wallet did not accept a batched donation (EIP-5792
 * wallet_sendCalls). The one-by-one flow may only follow when the wallet says
 * it cannot batch. After any other failure the batch may still go through, and
 * a second attempt could charge the donor twice.
 */

/** Shown when the donor declines the batch. */
export const BATCH_DECLINED_MESSAGE =
  "You declined the donation in your wallet. Nothing was sent.";

/** Shown when it is unknown whether the wallet sent the batch. */
export const BATCH_UNCERTAIN_MESSAGE =
  "Your wallet didn't confirm whether the donation was sent. Check your wallet's activity before you try again.";

/**
 * Codes that mean the wallet refused before sending because it cannot run the
 * batch: unknown method, unsupported method, capability, chain, bundle size,
 * upgrade declined, and atomic execution not available.
 */
const CANNOT_BATCH_CODES = new Set<unknown>([
  -32601,
  4200,
  5700,
  5710,
  5740,
  5750,
  5760,
  "UNSUPPORTED_OPERATION",
]);

const DECLINED_CODES = new Set<unknown>([4001, "ACTION_REJECTED"]);

const CANNOT_BATCH_TEXT =
  /unsupported|not supported|not implemented|does not exist|method not found/i;

interface WalletError {
  code?: unknown;
  message?: unknown;
  error?: WalletError;
  info?: { error?: WalletError };
}

/** What a failed wallet_sendCalls means for the donor. */
export type BatchFailure = "cannotBatch" | "declined" | "uncertain";

/**
 * Classify a wallet_sendCalls failure. ethers wraps the wallet's own error, so
 * both are read.
 * @param error - Error thrown by the provider
 * @returns Whether the wallet cannot batch, the donor declined, or neither is
 *   certain
 */
export function classifyBatchFailure(error: unknown): BatchFailure {
  const outer = (error ?? {}) as WalletError;
  const layers = [outer, outer.error, outer.info?.error];
  if (layers.some((layer) => DECLINED_CODES.has(layer?.code))) {
    return "declined";
  }
  const cannotBatch = layers.some(
    (layer) =>
      CANNOT_BATCH_CODES.has(layer?.code) ||
      (typeof layer?.message === "string" &&
        CANNOT_BATCH_TEXT.test(layer.message)),
  );
  return cannotBatch ? "cannotBatch" : "uncertain";
}
