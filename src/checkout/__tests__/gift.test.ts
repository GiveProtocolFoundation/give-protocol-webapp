import { describe, expect, it } from "@jest/globals";
import {
  formatMoney,
  giftTotals,
  giftUrl,
  parseAmount,
  readGift,
} from "../gift";

const CHARITY = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";

describe("readGift", () => {
  it("reads the gift from the link and writes the same link", () => {
    const gift = readGift(
      `?charity=${CHARITY}&amount=25.50&currency=eur&fees=1`,
    );
    expect(gift).toEqual({
      recipient: { type: "charity", id: CHARITY },
      amount: "25.50",
      currency: "EUR",
      coverFees: true,
      isMonthly: false,
    });
    if (!gift) throw new Error("No gift");
    expect(readGift(new URL(giftUrl(gift), "https://a.test").search)).toEqual(
      gift,
    );
  });

  it("reads a gift to a portfolio fund", () => {
    const gift = readGift(`?fund=${CHARITY}&amount=25`);
    expect(gift?.recipient).toEqual({ type: "fund", id: CHARITY });
    if (!gift) throw new Error("No gift");
    expect(giftUrl(gift)).toBe(
      `/checkout?fund=${CHARITY}&amount=25&currency=USD&fees=0`,
    );
  });

  it("needs a charity or fund id and falls back to USD", () => {
    expect(readGift("?charity=12-3456789&amount=25")).toBeNull();
    expect(readGift("?fund=1&amount=25")).toBeNull();
    expect(readGift(`?charity=${CHARITY}&currency=INR`)?.currency).toBe("USD");
  });
});

describe("parseAmount", () => {
  it.each([
    ["25", "USD", 2500],
    ["25.5", "USD", 2550],
    ["19,99", "EUR", 1999],
    [" 5 ", "USD", 500],
    ["3000", "JPY", 3000],
  ] as const)("reads %s %s", (text, currency, minor) => {
    expect(parseAmount(text, currency)).toBe(minor);
  });

  it.each([
    ["", "USD"],
    ["4.99", "USD"],
    ["-25", "USD"],
    ["1e3", "USD"],
    ["1,000", "USD"],
    ["1.000,00", "EUR"],
    ["25.123", "USD"],
    ["1000001", "USD"],
    ["799", "JPY"],
    ["1000.50", "JPY"],
  ] as const)("refuses %s %s", (text, currency) => {
    expect(parseAmount(text, currency)).toBeNull();
  });
});

describe("giftTotals", () => {
  it("adds the fee cover only when the donor chose it", () => {
    const gift = { currency: "USD", coverFees: false } as const;
    expect(giftTotals(2500, gift).totalMinor).toBe(2500);
    expect(giftTotals(2500, { ...gift, coverFees: true })).toEqual({
      feeMinor: 106,
      totalMinor: 2606,
    });
  });
});

describe("formatMoney", () => {
  it("uses the decimals of the currency", () => {
    expect(formatMoney(2606, "USD", "en")).toBe("$26.06");
    expect(formatMoney(3000, "JPY", "en")).toBe("¥3,000");
  });
});
