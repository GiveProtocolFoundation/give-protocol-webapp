/**
 * The card side of the donation modal hands the gift to /checkout and takes no
 * payment itself.
 */
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { useCallback, useState } from "react";
import type { GiftRecipient } from "@/checkout/gift";
import { getFiatCurrencyByCode } from "@/config/fiatCurrencies";
import type { FiatCurrencyConfig } from "@/config/fiatCurrencies";
import { getERC20TokensForChain } from "@/config/tokens";
import { PREFERRED_PAYMENT_METHOD_KEY } from "@/utils/givingPreference";

const isCardCheckoutOpen = jest.fn<() => boolean>();
jest.unstable_mockModule("@/config/cardCheckout", () => ({
  isCardCheckoutOpen,
}));

const { CardGift } = await import("../CardGift");

const ID = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";
const CHARITY: GiftRecipient = { type: "charity", id: ID };
const FUND: GiftRecipient = { type: "fund", id: ID };
const TOKEN = getERC20TokensForChain(8453)[0];
const USD = getFiatCurrencyByCode("USD") as FiatCurrencyConfig;

/** Keeps the amount and currency, as the donation modal does. */
function Harness({ recipient }: { recipient: GiftRecipient | null }) {
  const [amount, setAmount] = useState(0);
  const [currency, setCurrency] = useState(USD);
  const handleCurrencyChange = useCallback((next: FiatCurrencyConfig) => {
    setCurrency(next);
    setAmount(0);
  }, []);
  return (
    <CardGift
      recipient={recipient}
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
    localStorage.clear();
    isCardCheckoutOpen.mockReturnValue(true);
  });

  it("links to the checkout page with the chosen gift", () => {
    render(<Harness recipient={CHARITY} />);
    expect(continueLink()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "$50" }));
    expect(continueLink()?.getAttribute("href")).toBe(
      `/checkout?charity=${ID}&amount=50&currency=USD&fees=0`,
    );
  });

  it("sends other currencies to the same page", () => {
    render(<Harness recipient={CHARITY} />);
    typeAmount("40");
    fireEvent.change(screen.getByLabelText("Currency"), {
      target: { value: "EUR" },
    });
    expect(continueLink()).toBeNull();
    typeAmount("12.5");
    expect(continueLink()?.getAttribute("href")).toBe(
      `/checkout?charity=${ID}&amount=12.5&currency=EUR&fees=0`,
    );
  });

  it.each(["0", "-5", "4.99", "1000001"])(
    "does not continue with %s",
    (value) => {
      render(<Harness recipient={CHARITY} />);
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
    render(<Harness recipient={CHARITY} />);
    expect(screen.getByRole("status").textContent).toContain(
      "temporarily unavailable",
    );
    expect(screen.queryByPlaceholderText("Custom amount")).toBeNull();
  });

  it("links a gift to a portfolio fund", () => {
    render(<Harness recipient={FUND} />);
    fireEvent.click(screen.getByRole("button", { name: "$50" }));
    expect(continueLink()?.getAttribute("href")).toBe(
      `/checkout?fund=${ID}&amount=50&currency=USD&fees=0`,
    );
  });

  it("takes no card gift on a page without a charity or fund", () => {
    render(<Harness recipient={null} />);
    expect(screen.getByRole("status").textContent).toContain(
      "aren't available on this page",
    );
  });

  it("uses 2-column mobile preset grid, >=44px touch targets, bg-none select, and multi-char symbol padding", () => {
    render(<Harness recipient={CHARITY} />);

    const presetBtn = screen.getByRole("button", { name: "$50" });
    expect(presetBtn.className).toContain("min-h-[44px]");
    expect(presetBtn.className).toContain("whitespace-nowrap");
    expect(presetBtn.parentElement?.className).toContain("grid-cols-2");
    expect(presetBtn.parentElement?.className).toContain("sm:grid-cols-4");

    const currencySelect = screen.getByLabelText("Currency");
    expect(currencySelect.className).toContain("bg-none");
    expect(currencySelect.className).toContain("min-h-[48px]");
    expect(currencySelect.className).toContain("text-base");

    // 1-char "$" -> pl-8; 2-char "C$" -> pl-10; 3-char "CHF" -> pl-14
    expect(screen.getByPlaceholderText("Custom amount").className).toContain(
      "pl-8",
    );
    fireEvent.change(currencySelect, { target: { value: "CAD" } });
    expect(screen.getByPlaceholderText("Custom amount").className).toContain(
      "pl-10",
    );
    fireEvent.change(currencySelect, { target: { value: "CHF" } });
    expect(screen.getByPlaceholderText("Custom amount").className).toContain(
      "pl-14",
    );
  });

  it("passes frequency=monthly to /checkout and records card preference on continue", () => {
    render(
      <CardGift
        recipient={FUND}
        amount={50}
        onAmountChange={jest.fn()}
        currency={USD}
        onCurrencyChange={jest.fn()}
        selectedToken={TOKEN}
        frequency="monthly"
      />,
    );

    expect(screen.getByText(/per month/i)).toBeTruthy();
    const link = continueLink();
    expect(link?.getAttribute("href")).toBe(
      `/checkout?fund=${ID}&amount=50&currency=USD&fees=0&frequency=monthly`,
    );

    if (link) {
      fireEvent.click(link);
    }
    expect(localStorage.getItem(PREFERRED_PAYMENT_METHOD_KEY)).toBe("card");
  });
});
