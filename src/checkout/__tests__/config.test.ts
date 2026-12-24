import { describe, expect, it } from "@jest/globals";
import { decideConfig, googlePayEnvironment } from "../config";
import { config } from "../testing/fakes";

describe("decideConfig", () => {
  it("opens the page only when it is switched on", () => {
    expect(decideConfig("true", config)).toEqual(config);
    expect(decideConfig("false", config)).toBeNull();
    expect(decideConfig("", config)).toBeNull();
  });

  it("shows Google Pay and Apple Pay only when they are switched on", () => {
    expect(
      decideConfig("true", {
        ...config,
        hasGooglePay: undefined,
        hasApplePay: false,
      }),
    ).toMatchObject({ hasGooglePay: false, hasApplePay: false });
  });

  it("uses Google's live environment only with live PayPal", () => {
    expect(googlePayEnvironment(config)).toBe("TEST");
    expect(
      googlePayEnvironment({
        ...config,
        payPalOrigin: "https://www.paypal.com",
      }),
    ).toBe("PRODUCTION");
  });

  it.each(["payPalClientId", "payPalOrigin", "supabaseUrl", "supabaseKey"])(
    "stays closed without %s",
    (key) => {
      expect(decideConfig("true", { ...config, [key]: "" })).toBeNull();
    },
  );
});
