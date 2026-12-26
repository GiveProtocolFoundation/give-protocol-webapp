import { describe, it, expect } from "@jest/globals";
import {
  DAILY_WINDOW_SECONDS,
  DONATIONS_PAUSED_MESSAGE,
  describeDonationV3Refusal,
  findLimitProblem,
  formatLimit,
  limitProblemMessage,
  readDonationLimits,
  toTokenDecimal,
  type DonationV3Reader,
} from "./donationV3";

const USDC = { symbol: "USDC", decimals: 6 };
const ONE = 1000000n;
const START = 1000000n;
const TOKEN = "0x1111111111111111111111111111111111111111";
const LIMITS = {
  enabled: true,
  minDonation: ONE,
  perTxCap: 100n * ONE,
  dailyRemaining: 50n * ONE,
};

/**
 * A contract that has already taken some donations in its current window.
 * @param dailyVolume - Amount already donated
 * @returns Contract stub
 */
function contractWith(dailyVolume: bigint): DonationV3Reader {
  const config = {
    enabled: true,
    perTxCap: 100n * ONE,
    dailyCap: 500n * ONE,
    dailyWindowStart: START,
    dailyVolume,
    minDonation: ONE,
  };
  return { getFunction: () => () => Promise.resolve(config) };
}

/**
 * An ethers error carrying a decoded contract refusal.
 * @param name - Solidity error name
 * @param args - Its arguments
 * @returns Error-like value
 */
function refusal(name: string, args: unknown[] = []): unknown {
  return { revert: { name, args } };
}

describe("readDonationLimits", () => {
  it("subtracts what was donated in the current 24-hour window", async () => {
    const limits = await readDonationLimits(
      contractWith(200n * ONE),
      TOKEN,
      Number(START) + 60,
    );
    expect(limits).toEqual({
      enabled: true,
      minDonation: ONE,
      perTxCap: 100n * ONE,
      dailyRemaining: 300n * ONE,
    });
  });

  it("starts again once the window is over", async () => {
    const limits = await readDonationLimits(
      contractWith(500n * ONE),
      TOKEN,
      Number(START + DAILY_WINDOW_SECONDS),
    );
    expect(limits.dailyRemaining).toBe(500n * ONE);
  });

  it("never reports a negative remainder after the cap is lowered", async () => {
    const limits = await readDonationLimits(
      contractWith(900n * ONE),
      TOKEN,
      Number(START),
    );
    expect(limits.dailyRemaining).toBe(0n);
  });
});

describe("findLimitProblem", () => {
  it("accepts amounts at the exact minimum and at the remainder", () => {
    expect(findLimitProblem(ONE, LIMITS)).toBeNull();
    expect(findLimitProblem(50n * ONE, LIMITS)).toBeNull();
  });

  it("reports each limit an amount can break", () => {
    expect(findLimitProblem(ONE, { ...LIMITS, enabled: false })).toEqual({
      reason: "notAccepted",
    });
    expect(findLimitProblem(ONE - 1n, LIMITS)).toEqual({
      reason: "belowMinimum",
      limit: ONE,
    });
    expect(findLimitProblem(101n * ONE, LIMITS)).toEqual({
      reason: "aboveMaximum",
      limit: 100n * ONE,
    });
    expect(findLimitProblem(51n * ONE, LIMITS)).toEqual({
      reason: "dailyLimit",
      limit: 50n * ONE,
    });
  });
});

describe("toTokenDecimal", () => {
  it("drops decimals the token cannot represent, without rounding up", () => {
    expect(toTokenDecimal("1.99999999", 6)).toBe("1.999999");
    expect(toTokenDecimal("12", 6)).toBe("12");
    expect(toTokenDecimal("12.5", 0)).toBe("12");
  });

  it("writes exponent notation as a plain decimal", () => {
    expect(toTokenDecimal("1e-7", 18)).toBe("0.000000100000000000");
    expect(toTokenDecimal("1e-7", 6)).toBe("0.000000");
  });
});

describe("limit messages", () => {
  it("formats whole amounts without a trailing zero", () => {
    expect(formatLimit(100n * ONE, 6)).toBe("100");
    expect(formatLimit(ONE / 2n, 6)).toBe("0.5");
  });

  it("names the limit and the currency", () => {
    const limit = 5n * ONE;
    expect(limitProblemMessage({ reason: "notAccepted" }, USDC)).toContain(
      "USDC donations aren't accepted",
    );
    expect(
      limitProblemMessage({ reason: "belowMinimum", limit }, USDC),
    ).toContain("minimum donation is 5 USDC");
    expect(
      limitProblemMessage({ reason: "aboveMaximum", limit }, USDC),
    ).toContain("maximum per donation is 5 USDC");
    expect(
      limitProblemMessage({ reason: "dailyLimit", limit }, USDC),
    ).toContain("5 USDC of it is left");
  });
});

/**
 * The message a donor sees for a refusal on Base.
 * @param name - Solidity error name
 * @param args - Its arguments
 * @returns The message, if any
 */
function explain(name: string, args: unknown[] = []): string | null {
  return describeDonationV3Refusal(refusal(name, args), USDC, "Base");
}

describe("describeDonationV3Refusal", () => {
  it("explains each refusal the contract raises", () => {
    expect(explain("EnforcedPause")).toBe(DONATIONS_PAUSED_MESSAGE);
    expect(explain("CharityNotRegistered", [TOKEN])).toContain("Base");
    expect(explain("CharityNotActive", [TOKEN])).toContain("Base");
    expect(explain("TokenNotAllowed", [TOKEN])).toContain("aren't accepted");
    expect(explain("ExceedsPerTxCap", [TOKEN, 9n, 100n * ONE])).toContain(
      "100 USDC",
    );
    expect(
      explain("ExceedsDailyCap", [TOKEN, 9n, 480n * ONE, 500n * ONE]),
    ).toContain("20 USDC");
    expect(explain("ExceedsDailyCap", [TOKEN, 9n, 5n, 4n])).toContain("0 USDC");
    expect(explain("InvalidAmount", [1n, "below min"])).toContain("minimum");
    expect(explain("Error", ["Transfer to charity failed"])).toContain(
      "charity's wallet refused",
    );
  });

  it("leaves other failures to the caller", () => {
    expect(describeDonationV3Refusal(refusal("Error", ["x"]), USDC)).toBeNull();
    expect(describeDonationV3Refusal(refusal("Other"), USDC)).toBeNull();
    expect(describeDonationV3Refusal(new Error("rpc down"), USDC)).toBeNull();
    expect(describeDonationV3Refusal(null, USDC)).toBeNull();
  });
});
