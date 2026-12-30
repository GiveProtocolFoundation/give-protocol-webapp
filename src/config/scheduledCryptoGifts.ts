import { getEnv } from "./env";

/**
 * Whether donors can set up new scheduled crypto gifts. Off by default: the
 * contract behind them holds a donor's tokens for up to 60 months and is outside
 * the external audit scope. Gifts already set up can still be seen and
 * cancelled either way.
 * @returns True when new schedules are allowed
 */
export function isScheduledCryptoOpen(): boolean {
  return getEnv("VITE_ENABLE_SCHEDULED_CRYPTO_GIFTS") === "true";
}
