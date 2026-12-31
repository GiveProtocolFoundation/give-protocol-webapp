import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen } from "@testing-library/react";

const isMonthlyCardCheckoutOpen = jest.fn(() => false);
jest.unstable_mockModule("@/config/cardCheckout", () => ({
  isCardCheckoutOpen: jest.fn(() => true),
  isMonthlyCardCheckoutOpen,
}));
const isScheduledCryptoOpen = jest.fn(() => false);
jest.unstable_mockModule("@/config/scheduledCryptoGifts", () => ({
  isScheduledCryptoOpen,
}));
jest.unstable_mockModule("../DonationModal", () => ({
  /** Stand-in for the donation modal. */
  DonationModal: () => <div />,
}));

const { GivingOptionsCard } = await import("../GivingButtons");

/** Renders the card for a sample charity. */
function renderCard() {
  render(<GivingOptionsCard charityName="Test Charity" charityAddress="0x1" />);
}

describe("GivingOptionsCard", () => {
  beforeEach(() => {
    isMonthlyCardCheckoutOpen.mockReturnValue(false);
    isScheduledCryptoOpen.mockReturnValue(false);
  });

  it("offers only Give Once while no monthly gift is possible", () => {
    renderCard();
    expect(screen.getByRole("button", { name: /give once/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /give monthly/i })).toBeNull();
  });

  it.each([
    ["monthly card gifts", isMonthlyCardCheckoutOpen],
    ["scheduled crypto gifts", isScheduledCryptoOpen],
  ])("offers Give Monthly when %s are open", (_name, gate) => {
    gate.mockReturnValue(true);
    renderCard();
    expect(screen.getByRole("button", { name: /give monthly/i })).toBeTruthy();
  });
});
