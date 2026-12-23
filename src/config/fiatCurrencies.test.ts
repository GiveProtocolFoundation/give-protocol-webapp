import {
  FIAT_CURRENCIES,
  getFiatCurrencyByCode,
  getEnabledCurrencies,
  isZeroDecimalCurrency,
  formatCurrencyAmount,
  getFiatMinimum,
} from "./fiatCurrencies";
import type { FiatCurrencyConfig } from "./fiatCurrencies";

describe("fiatCurrencies", () => {
  describe("FIAT_CURRENCIES", () => {
    it("should contain at least one currency", () => {
      expect(FIAT_CURRENCIES.length).toBeGreaterThan(0);
    });

    it("should have USD as the first currency with Helcim processor", () => {
      const usd = FIAT_CURRENCIES[0];
      expect(usd.code).toBe("USD");
      expect(usd.processor).toBe("helcim");
      expect(usd.enabled).toBe(true);
    });

    it("should have non-USD currencies with PayPal processor", () => {
      const nonUsd = FIAT_CURRENCIES.filter((c) => c.code !== "USD");
      nonUsd.forEach((currency) => {
        expect(currency.processor).toBe("paypal");
      });
    });

    it("should have valid structure for all currencies", () => {
      FIAT_CURRENCIES.forEach((currency) => {
        expect(currency.code).toMatch(/^[A-Z]{3}$/);
        expect(currency.name).toBeTruthy();
        expect(currency.symbol).toBeTruthy();
        expect(currency.presets.length).toBeGreaterThan(0);
        expect(typeof currency.enabled).toBe("boolean");
      });
    });
  });

  describe("getFiatCurrencyByCode", () => {
    it("should return currency config for valid code", () => {
      const usd = getFiatCurrencyByCode("USD");
      expect(usd).toBeDefined();
      expect(usd?.code).toBe("USD");
      expect(usd?.symbol).toBe("$");
    });

    it("should be case-insensitive", () => {
      const eur = getFiatCurrencyByCode("eur");
      expect(eur).toBeDefined();
      expect(eur?.code).toBe("EUR");
    });

    it("should return undefined for unknown code", () => {
      expect(getFiatCurrencyByCode("XYZ")).toBeUndefined();
    });

    it("should return undefined for empty string", () => {
      expect(getFiatCurrencyByCode("")).toBeUndefined();
    });
  });

  describe("getEnabledCurrencies", () => {
    it("should return only enabled currencies", () => {
      const enabled = getEnabledCurrencies();
      enabled.forEach((c) => {
        expect(c.enabled).toBe(true);
      });
    });

    it("should include USD", () => {
      const enabled = getEnabledCurrencies();
      expect(enabled.some((c) => c.code === "USD")).toBe(true);
    });

    it("should leave out currencies PayPal does not support", () => {
      const codes = getEnabledCurrencies().map((currency) => currency.code);
      expect(codes).toEqual(["USD", "EUR", "GBP", "CAD", "AUD", "JPY", "CHF"]);
    });

    it("should still resolve disabled currencies by code", () => {
      expect(getFiatCurrencyByCode("INR")?.enabled).toBe(false);
      expect(getFiatCurrencyByCode("KRW")?.enabled).toBe(false);
      expect(getFiatCurrencyByCode("NGN")?.enabled).toBe(false);
    });
  });

  describe("isZeroDecimalCurrency", () => {
    it("should return true for JPY", () => {
      expect(isZeroDecimalCurrency("JPY")).toBe(true);
    });

    it("should return true for KRW", () => {
      expect(isZeroDecimalCurrency("KRW")).toBe(true);
    });

    it("should be case-insensitive", () => {
      expect(isZeroDecimalCurrency("jpy")).toBe(true);
    });

    it("should return false for USD", () => {
      expect(isZeroDecimalCurrency("USD")).toBe(false);
    });

    it("should return false for EUR", () => {
      expect(isZeroDecimalCurrency("EUR")).toBe(false);
    });
  });

  describe("formatCurrencyAmount", () => {
    it("should format USD with 2 decimals", () => {
      const usd: FiatCurrencyConfig = {
        code: "USD",
        name: "US Dollar",
        symbol: "$",
        processor: "helcim",
        presets: [25, 50, 100],
        minimum: 5,
        enabled: true,
      };
      expect(formatCurrencyAmount(25, usd)).toBe("$25.00");
    });

    it("should format JPY with 0 decimals", () => {
      const jpy: FiatCurrencyConfig = {
        code: "JPY",
        name: "Japanese Yen",
        symbol: "¥",
        processor: "paypal",
        presets: [3000, 5000],
        minimum: 5,
        enabled: true,
      };
      expect(formatCurrencyAmount(3000, jpy)).toBe("¥3,000");
    });

    it("should format large amounts with thousands separators", () => {
      const usd: FiatCurrencyConfig = {
        code: "USD",
        name: "US Dollar",
        symbol: "$",
        processor: "helcim",
        presets: [25],
        minimum: 5,
        enabled: true,
      };
      expect(formatCurrencyAmount(1000000, usd)).toBe("$1,000,000.00");
    });

    it("should format KRW with 0 decimals", () => {
      const krw: FiatCurrencyConfig = {
        code: "KRW",
        name: "Korean Won",
        symbol: "₩",
        processor: "paypal",
        presets: [10000],
        minimum: 5,
        enabled: true,
      };
      expect(formatCurrencyAmount(50000, krw)).toBe("₩50,000");
    });
  });
});

describe("card minimums", () => {
  it("is USD 5 for USD", () => {
    const usd = getFiatCurrencyByCode("USD");
    if (!usd) throw new Error("USD missing");
    expect(getFiatMinimum(usd)).toEqual({ value: 5, label: "$5" });
  });

  it("formats whole-unit currencies with separators", () => {
    const krw = getFiatCurrencyByCode("KRW");
    if (!krw) throw new Error("KRW missing");
    expect(getFiatMinimum(krw).label).toBe("₩7,000");
  });

  it("every currency has a positive minimum below its smallest preset", () => {
    for (const c of FIAT_CURRENCIES) {
      expect(c.minimum).toBeGreaterThan(0);
      expect(Math.min(...c.presets)).toBeGreaterThanOrEqual(c.minimum);
    }
  });

  it("matches the server-side minimums in supabase/functions/_shared", () => {
    // Kept in sync by hand; see _shared/fiat-minimums.ts
    const server: Record<string, number> = {
      USD: 5,
      EUR: 5,
      GBP: 5,
      CAD: 7,
      AUD: 8,
      JPY: 800,
      CHF: 5,
      INR: 450,
      KRW: 7000,
      NGN: 8000,
    };
    for (const c of FIAT_CURRENCIES) {
      expect(c.minimum).toBe(server[c.code]);
    }
  });
});
