/**
 * DonationV3 helpers: the per-currency limits the contract enforces, and plain
 * messages for the reasons it refuses a donation.
 *
 * DonationV3 accepts only the currencies on its own list. Each has a minimum, a
 * maximum per donation, and a maximum per 24 hours shared by all donors on that
 * network. Checking them first means a donor is not asked to approve a token
 * for a donation the contract would refuse.
 */

import { formatUnits } from "ethers";
import { charityNotReadyMessage } from "@/utils/charityRegistration";

/** Length of the contract's rolling window (CAP_WINDOW). */
export const DAILY_WINDOW_SECONDS = 24n * 60n * 60n;

/** The part of a contract these helpers use. */
export interface DonationV3Reader {
  getFunction: (_name: string) => (..._args: unknown[]) => Promise<unknown>;
}

/** Limits for one currency, in raw token units. */
export interface DonationLimits {
  enabled: boolean;
  minDonation: bigint;
  perTxCap: bigint;
  /** What the network can still accept in the current 24-hour window */
  dailyRemaining: bigint;
}

/** Why an amount cannot be donated, with the limit it breaks. */
export type LimitProblem =
  | { reason: "notAccepted" }
  | { reason: "belowMinimum" | "aboveMaximum" | "dailyLimit"; limit: bigint };

interface TokenConfigResult {
  enabled: boolean;
  perTxCap: bigint;
  dailyCap: bigint;
  dailyWindowStart: bigint;
  dailyVolume: bigint;
  minDonation: bigint;
}

/**
 * Read a currency's limits from the contract.
 * @param contract - DonationV3 on the connected chain
 * @param tokenAddress - Token address, or the zero address for the native coin
 * @param nowSeconds - Current time, to tell whether the 24-hour window is over
 * @returns The currency's limits
 */
export async function readDonationLimits(
  contract: DonationV3Reader,
  tokenAddress: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<DonationLimits> {
  const config = (await contract.getFunction("tokenConfigs")(
    tokenAddress,
  )) as TokenConfigResult;
  const windowOver =
    BigInt(nowSeconds) >= config.dailyWindowStart + DAILY_WINDOW_SECONDS;
  const used = windowOver ? 0n : config.dailyVolume;
  return {
    enabled: config.enabled,
    minDonation: config.minDonation,
    perTxCap: config.perTxCap,
    dailyRemaining: config.dailyCap > used ? config.dailyCap - used : 0n,
  };
}

/**
 * Check an amount against a currency's limits, in the contract's order.
 * @param amount - Donation amount in raw token units
 * @param limits - The currency's limits
 * @returns The first limit the amount breaks, or null when it is acceptable
 */
export function findLimitProblem(
  amount: bigint,
  limits: DonationLimits,
): LimitProblem | null {
  if (!limits.enabled) return { reason: "notAccepted" };
  if (amount < limits.minDonation) {
    return { reason: "belowMinimum", limit: limits.minDonation };
  }
  if (amount > limits.perTxCap) {
    return { reason: "aboveMaximum", limit: limits.perTxCap };
  }
  if (amount > limits.dailyRemaining) {
    return { reason: "dailyLimit", limit: limits.dailyRemaining };
  }
  return null;
}

/**
 * Format raw token units without a trailing ".0".
 * @param amount - Raw token units
 * @param decimals - Token decimals
 * @returns Plain decimal text
 */
export function formatLimit(amount: bigint, decimals: number): string {
  return formatUnits(amount, decimals).replace(/\.0$/, "");
}

/**
 * Write a number as a plain decimal the token can represent. Amounts converted
 * from dollars often carry more decimals than a 6-decimal token such as USDC
 * allows, and very small ones print as "1e-7"; both make parseUnits throw.
 * Extra decimals are dropped, never rounded up.
 * @param amount - Amount as text
 * @param decimals - Token decimals
 * @returns The amount with at most that many decimals
 */
export function toTokenDecimal(amount: string, decimals: number): string {
  const plain = /e/i.test(amount)
    ? Number(amount).toFixed(Math.min(decimals + 2, 100))
    : amount;
  const [whole, fraction = ""] = plain.split(".");
  const kept = fraction.slice(0, decimals);
  return kept === "" ? whole : `${whole}.${kept}`;
}

/** The currency a message is about. */
export interface MessageToken {
  symbol: string;
  decimals: number;
}

/** Shown when the contract is paused. */
export const DONATIONS_PAUSED_MESSAGE =
  "Crypto donations are paused right now. Nothing was sent. Please try again later, or donate by card.";

/**
 * Message for a donation that breaks one of the contract's limits.
 * @param problem - The broken limit
 * @param token - Currency being donated
 * @returns A plain-language explanation
 */
export function limitProblemMessage(
  problem: LimitProblem,
  token: MessageToken,
): string {
  if (problem.reason === "notAccepted") {
    return `${token.symbol} donations aren't accepted on this network. Nothing was sent. Choose another currency.`;
  }
  const limit = `${formatLimit(problem.limit, token.decimals)} ${token.symbol}`;
  if (problem.reason === "belowMinimum") {
    return `The minimum donation is ${limit}. Nothing was sent.`;
  }
  if (problem.reason === "aboveMaximum") {
    return `The maximum per donation is ${limit}. Nothing was sent.`;
  }
  return `This network has a 24-hour donation limit, and ${limit} of it is left. Nothing was sent. Try a smaller amount, another currency or another network.`;
}

/** A decoded contract refusal, as ethers attaches it to the error. */
interface DecodedRevert {
  name: string;
  args: ArrayLike<unknown>;
}

/**
 * Get the decoded refusal from an ethers error.
 * @param error - Error thrown by a contract call
 * @returns The refusal, or null when the call failed for another reason
 */
function getRevert(error: unknown): DecodedRevert | null {
  const revert = (error as { revert?: DecodedRevert | null } | null)?.revert;
  return revert && typeof revert.name === "string" ? revert : null;
}

/**
 * Explain a refusal that DonationV3 itself raised.
 * @param error - Error thrown by a contract call
 * @param token - Currency being donated
 * @param chainName - Connected network name, if known
 * @returns A plain-language message, or null when the contract did not refuse
 */
export function describeDonationV3Refusal(
  error: unknown,
  token: MessageToken,
  chainName?: string,
): string | null {
  const revert = getRevert(error);
  if (!revert) return null;
  const { name, args } = revert;
  switch (name) {
    case "EnforcedPause":
      return DONATIONS_PAUSED_MESSAGE;
    case "CharityNotRegistered":
      return charityNotReadyMessage("not_registered", chainName);
    case "CharityNotActive":
      return charityNotReadyMessage("inactive", chainName);
    case "TokenNotAllowed":
      return limitProblemMessage({ reason: "notAccepted" }, token);
    case "ExceedsPerTxCap":
      return limitProblemMessage(
        { reason: "aboveMaximum", limit: args[2] as bigint },
        token,
      );
    case "ExceedsDailyCap": {
      const used = args[2] as bigint;
      const cap = args[3] as bigint;
      return limitProblemMessage(
        { reason: "dailyLimit", limit: cap > used ? cap - used : 0n },
        token,
      );
    }
    case "InvalidAmount":
      return "This amount is below the minimum donation for this currency. Nothing was sent.";
    case "Error":
      return args[0] === "Transfer to charity failed"
        ? "The charity's wallet refused the transfer. Nothing was sent."
        : null;
    default:
      return null;
  }
}
