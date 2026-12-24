/**
 * Monthly gifts are wallet-only: the modal must never offer a monthly card gift.
 */
import { jest, describe, it, expect } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import type { DonationFrequency } from "../types/donation";

jest.unstable_mockModule("../DonationForm", () => ({
  /** Stand-in for the one-time wallet form. */
  DonationForm: () => <div data-testid="wallet-once-form" />,
}));
jest.unstable_mockModule("../ScheduledDonationForm", () => ({
  /** Stand-in for the monthly wallet form. */
  ScheduledDonationForm: () => <div data-testid="wallet-monthly-form" />,
}));
jest.unstable_mockModule("../CardGift", () => ({
  /** Stand-in for the card step. */
  CardGift: () => <div data-testid="card-gift" />,
}));
const isCardCheckoutOpen = jest.fn(() => true);
jest.unstable_mockModule("@/config/cardCheckout", () => ({
  isCardCheckoutOpen,
}));
jest.unstable_mockModule("../TrustSignals", () => ({
  /** Stand-in for the trust signals footer. */
  TrustSignals: () => <div />,
}));

const { DonationModal } = await import("../DonationModal");

/** Renders the modal with the given entry options. */
function renderModal(
  frequency: DonationFrequency,
  cryptoAvailable = true,
  charityId = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2",
) {
  return render(
    <DonationModal
      charityName="Test Charity"
      charityAddress="0x0000000000000000000000000000000000000001"
      charityId={charityId}
      frequency={frequency}
      onClose={jest.fn()}
      cryptoAvailable={cryptoAvailable}
    />,
  );
}

describe("DonationModal frequency", () => {
  it("opens a one-time gift on card without a monthly option", () => {
    renderModal("once");
    expect(screen.getByTestId("card-gift")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();
  });

  it("opens on the wallet while card gifts are switched off", () => {
    isCardCheckoutOpen.mockReturnValueOnce(false);
    renderModal("once");
    expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    expect(screen.queryByTestId("card-gift")).toBeNull();
  });

  it("opens a monthly gift on the wallet", () => {
    renderModal("monthly");
    expect(screen.getByTestId("wallet-monthly-form")).toBeTruthy();
    expect(screen.queryByTestId("card-gift")).toBeNull();
  });

  it("falls back to a one-time card gift when no wallet is available", () => {
    renderModal("monthly", false);
    expect(screen.getByTestId("card-gift")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();
  });

  it("offers monthly after switching to the wallet", () => {
    renderModal("once");
    fireEvent.click(screen.getByRole("button", { name: "Wallet" }));
    expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByTestId("wallet-monthly-form")).toBeTruthy();
  });

  it("drops monthly when switching from the wallet to card", () => {
    renderModal("monthly");
    fireEvent.click(screen.getByRole("button", { name: "Card" }));
    expect(screen.getByTestId("card-gift")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();
  });

  it("opens on the wallet when the page has no charity for a card gift", () => {
    renderModal("once", true, "1");
    expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Card" }));
    expect(screen.getByTestId("card-gift")).toBeTruthy();
  });
});
