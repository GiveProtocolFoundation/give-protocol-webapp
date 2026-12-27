import { jest, describe, it, expect } from "@jest/globals";

const getEnv = jest.fn<(_key: string) => string | undefined>();
jest.unstable_mockModule("./env", () => ({ getEnv }));

const { isCardCheckoutOpen, isMonthlyCardCheckoutOpen } = await import(
  "./cardCheckout"
);

describe("isCardCheckoutOpen", () => {
  it.each([
    ["true", true],
    ["false", false],
    ["", false],
    [undefined, false],
  ])("is %s -> %s", (value, expected) => {
    getEnv.mockReturnValue(value);
    expect(isCardCheckoutOpen()).toBe(expected);
    expect(getEnv).toHaveBeenCalledWith("VITE_PAYPAL_CHECKOUT_ENABLED");
  });
});

describe("isMonthlyCardCheckoutOpen", () => {
  it.each([
    ["true", "true", true],
    ["true", "false", false],
    ["false", "true", false],
    [undefined, "true", false],
  ])(
    "card=%s, monthly=%s -> %s",
    (cardEnabled, monthlyEnabled, expected) => {
      getEnv.mockImplementation((key: string) =>
        key === "VITE_PAYPAL_CHECKOUT_ENABLED" ? cardEnabled : monthlyEnabled,
      );
      expect(isMonthlyCardCheckoutOpen()).toBe(expected);
    },
  );
});
