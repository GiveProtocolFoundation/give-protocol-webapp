import { describe, it, expect } from "@jest/globals";
import {
  fiatChargedAmount,
  fiatUsdAmount,
  minorToMajor,
  sumFiatUsd,
} from "./fiatAmounts";

const usdGift = { amount_cents: 2500, currency: "USD" };
const euroGift = {
  amount_cents: 5000,
  currency: "EUR",
  settled_gross_minor: 5800,
  settlement_currency: "USD",
};
const yenGift = {
  amount_cents: 3000,
  currency: "JPY",
  settled_gross_minor: 1950,
  settlement_currency: "USD",
};
const unsettledGift = { amount_cents: 7000, currency: "EUR" };

describe("fiatAmounts", () => {
  it("converts minor units by currency", () => {
    expect(minorToMajor(2500, "USD")).toBe(25);
    expect(minorToMajor(3000, "JPY")).toBe(3000);
  });

  it("returns the charged amount in the donor's currency", () => {
    expect(fiatChargedAmount(euroGift)).toBe(50);
    expect(fiatChargedAmount(yenGift)).toBe(3000);
    expect(fiatChargedAmount({ amount_cents: null, currency: "USD" })).toBe(0);
  });

  it("uses the settled USD amount for other currencies", () => {
    expect(fiatUsdAmount(usdGift)).toBe(25);
    expect(fiatUsdAmount({ amount_cents: 2500, currency: "usd" })).toBe(25);
    expect(fiatUsdAmount(euroGift)).toBe(58);
    expect(fiatUsdAmount(yenGift)).toBe(19.5);
  });

  it("has no USD value until the gift is settled in USD", () => {
    expect(fiatUsdAmount(unsettledGift)).toBeNull();
    expect(
      fiatUsdAmount({
        ...unsettledGift,
        settled_gross_minor: 6900,
        settlement_currency: "EUR",
      }),
    ).toBeNull();
  });

  it("never adds different currencies together", () => {
    expect(sumFiatUsd([usdGift, euroGift, yenGift, unsettledGift])).toBe(102.5);
    expect(sumFiatUsd(null)).toBe(0);
  });
});
