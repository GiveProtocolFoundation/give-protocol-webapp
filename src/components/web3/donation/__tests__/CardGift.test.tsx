/**
 * The card side of the donation modal hands the gift to /checkout and takes no
 * payment itself.
 */
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { useCallback, useState } from "react";
import { getFiatCurrencyByCode } from "@/config/fiatCurrencies";
import type { FiatCurrencyConfig } from "@/config/fiatCurrencies";
import { getERC20TokensForChain } from "@/config/tokens";

const isCardCheckoutOpen = jest.fn<() => boolean>();
jest.unstable_mockModule("@/config/cardCheckout", () => ({
  isCardCheckoutOpen,
}));

const { CardGift } = await import("../CardGift");

const CHARITY = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";
const TOKEN = getERC20TokensForChain(8453)[0];
const USD = getFiatCurrencyByCode("USD") as FiatCurrencyConfig;

/** Keeps the amount and currency, as the donation modal does. */
function Harness({ charityId }: { charityId?: string }) {
  const [amount, setAmount] = useState(0);
  const [currency, setCurrency] = useState(USD);
  const handleCurrencyChange = useCallback((next: FiatCurrencyConfig) => {
    setCurrency(next);
    setAmount(0);
  }, []);
  return (
    <CardGift
      charityId={charityId}
      amount={amount}
      onAmountChange={setAmount}
      currency={currency}
      onCurrencyChange={handleCurrencyChange}
      selectedToken={TOKEN}
    />
  );
}

/** Link to the checkout page, or null while the amount is not allowed. */
function continueLink(): HTMLElement | null {
  return screen.queryByRole("link", { name: "Continue to secure payment" });
}

/** Types a custom amount. */
function typeAmount(value: string): void {
  fireEvent.change(screen.getByPlaceholderText("Custom amount"), {
    target: { value },
  });
}

describe("CardGift", () => {
  beforeEach(() => {
    isCardCheckoutOpen.mockReturnValue(true);
  });

  it("links to the checkout page with the chosen gift", () => {
    render(<Harness charityId={CHARITY} />);
    expect(continueLink()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "$50" }));
    expect(continueLink()?.getAttribute("href")).toBe(
      `/checkout?charity=${CHARITY}&amount=50&currency=USD&fees=0`,
    );
  });

  it("sends other currencies to the same page", () => {
    render(<Harness charityId={CHARITY} />);
    typeAmount("40");
    fireEvent.change(screen.getByLabelText("Currency"), {
      target: { value: "EUR" },
    });
    expect(continueLink()).toBeNull();
    typeAmount("12.5");
    expect(continueLink()?.getAttribute("href")).toBe(
      `/checkout?charity=${CHARITY}&amount=12.5&currency=EUR&fees=0`,
    );
  });

  it.each(["0", "-5", "4.99", "1000001"])(
    "does not continue with %s",
    (value) => {
      render(<Harness charityId={CHARITY} />);
      typeAmount(value);
      expect(continueLink()).toBeNull();
      expect(
        screen
          .getByRole("button", { name: "Continue to secure payment" })
          .hasAttribute("disabled"),
      ).toBe(true);
    },
  );

  it("says card gifts are unavailable while the checkout page is closed", () => {
    isCardCheckoutOpen.mockReturnValue(false);
    render(<Harness charityId={CHARITY} />);
    expect(screen.getByRole("status").textContent).toContain(
      "temporarily unavailable",
    );
    expect(screen.queryByPlaceholderText("Custom amount")).toBeNull();
  });

  it.each([undefined, "1", "0x1234567890123456789012345678901234567890"])(
    "takes no card gift without a charity page id (%s)",
    (charityId) => {
      render(<Harness charityId={charityId} />);
      expect(screen.getByRole("status").textContent).toContain(
        "individual charities",
      );
    },
  );
});
