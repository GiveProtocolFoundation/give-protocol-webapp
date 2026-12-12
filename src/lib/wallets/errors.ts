/**
 * Wallet connection errors shared by providers, contexts and UI.
 */

/** Error name used to recognise a connection the donor cancelled. */
const CANCELLED_ERROR_NAME = "WalletConnectionCancelledError";

/**
 * Thrown when the donor closes a wallet picker before approving a connection.
 * This is a normal choice, not a failure, so the UI should not show it as an error.
 */
export class WalletConnectionCancelledError extends Error {
  constructor(message = "Connection request cancelled") {
    super(message);
    this.name = CANCELLED_ERROR_NAME;
  }
}

/**
 * Whether an error means the donor cancelled the connection.
 * Checks the name rather than instanceof so it survives re-wrapping across bundles.
 * @param error - Any thrown value
 * @returns True when the donor cancelled
 */
export function isWalletConnectionCancelled(error: unknown): boolean {
  return error instanceof Error && error.name === CANCELLED_ERROR_NAME;
}
