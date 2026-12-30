/**
 * Adaptive default selection and wallet-detection UX for DonationModal.
 */
import {
  jest,
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { getDonationDeployment, isCryptoGivingOpen } from "@/config/contracts";
import { PREFERRED_PAYMENT_METHOD_KEY } from "@/utils/givingPreference";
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
  /** Stand-in for the card step exposing its frequency prop. */
  CardGift: ({ frequency = "once" }: { frequency?: DonationFrequency }) => (
    <div data-testid="card-gift" data-frequency={frequency} />
  ),
}));
jest.unstable_mockModule("../WalletNetworkNotice", () => ({
  /** Stand-in for the network notice. */
  WalletNetworkNotice: () => <div data-testid="network-notice" />,
}));
const isCardCheckoutOpen = jest.fn(() => true);
const isMonthlyCardCheckoutOpen = jest.fn(() => false);
jest.unstable_mockModule("@/config/cardCheckout", () => ({
  isCardCheckoutOpen,
  isMonthlyCardCheckoutOpen,
}));
const isScheduledCryptoOpen = jest.fn(() => false);
jest.unstable_mockModule("@/config/scheduledCryptoGifts", () => ({
  isScheduledCryptoOpen,
}));
jest.unstable_mockModule("../TrustSignals", () => ({
  /** Stand-in for the trust signals footer. */
  TrustSignals: () => <div />,
}));

const { DonationModal } = await import("../DonationModal");

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseMultiChain = jest.mocked(useMultiChainContext);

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

describe("DonationModal adaptive defaults and frequency", () => {
  const originalEthereum = (window as Window & { ethereum?: unknown }).ethereum;

  beforeEach(() => {
    localStorage.clear();
    delete (window as Window & { ethereum?: unknown }).ethereum;
    isCardCheckoutOpen.mockReturnValue(true);
    isMonthlyCardCheckoutOpen.mockReturnValue(false);
    isScheduledCryptoOpen.mockReturnValue(false);
    jest.mocked(isCryptoGivingOpen).mockReturnValue(true);
    jest.mocked(getDonationDeployment).mockReturnValue({
      version: "v3",
      address: "0x2222222222222222222222222222222222222222",
      chainId: 8453,
    });
    mockUseWeb3.mockReturnValue({
      isConnected: false,
      connect: jest.fn(),
      chainId: 8453,
      address: null,
      provider: null,
      signer: null,
      isConnecting: false,
      error: null,
      disconnect: jest.fn(),
      switchChain: jest.fn(),
    } as ReturnType<typeof useWeb3>);
    mockUseMultiChain.mockReturnValue({
      wallet: null,
      accounts: [],
      activeAccount: null,
      activeChainType: "evm",
      isConnected: false,
      isConnecting: false,
      error: null,
      connect: jest.fn(),
      disconnect: jest.fn(),
      switchAccount: jest.fn(),
      switchChainType: jest.fn(),
      switchChain: jest.fn(),
      clearError: jest.fn(),
    } as unknown as ReturnType<typeof useMultiChainContext>);
  });

  afterEach(() => {
    if (originalEthereum !== undefined) {
      (window as Window & { ethereum?: unknown }).ethereum = originalEthereum;
    } else {
      delete (window as Window & { ethereum?: unknown }).ethereum;
    }
  });

  describe("when NO wallet is detected and none is connected", () => {
    it("defaults directly to Card without the top 50/50 toggle and shows subtle secondary Crypto option", () => {
      renderModal("once");
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Wallet" })).toBeNull();
      expect(
        screen.getByRole("button", { name: "Pay with Crypto / Wallet" }),
      ).toBeTruthy();
    });

    it("reveals the Wallet prompt and segmented toggle when Pay with Crypto / Wallet is clicked", () => {
      renderModal("once");
      fireEvent.click(
        screen.getByRole("button", { name: "Pay with Crypto / Wallet" }),
      );
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Card" })).toBeTruthy();

      // Switching back to Card returns to the clean zero-friction Card view
      fireEvent.click(screen.getByRole("button", { name: "Card" }));
      expect(screen.getByTestId("card-gift")).toBeTruthy();
    });

    it("defaults Give Monthly to Card (monthly) when monthly card checkout is open", () => {
      isMonthlyCardCheckoutOpen.mockReturnValue(true);
      renderModal("monthly");
      const cardGift = screen.getByTestId("card-gift");
      expect(cardGift.getAttribute("data-frequency")).toBe("monthly");
      expect(screen.getByRole("button", { name: "Monthly" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Give Once" })).toBeTruthy();
    });

    it("defaults Give Monthly to one-time Card when monthly card checkout is off and no wallet is connected", () => {
      isMonthlyCardCheckoutOpen.mockReturnValue(false);
      renderModal("monthly");
      const cardGift = screen.getByTestId("card-gift");
      expect(cardGift.getAttribute("data-frequency")).toBe("once");
      expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();
    });

    it("hides the secondary Crypto link when cryptoAvailable is false", () => {
      renderModal("once", false);
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Pay with Crypto / Wallet" }),
      ).toBeNull();
    });
  });

  describe("when a browser wallet IS detected (window.ethereum or EIP-6963)", () => {
    beforeEach(() => {
      (window as Window & { ethereum?: unknown }).ethereum = {
        isMetaMask: true,
      };
    });

    it("shows Card and Wallet side by side and defaults to Card when unconnected with no history", () => {
      renderModal("once");
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Wallet" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Card" })).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Pay with Crypto / Wallet" }),
      ).toBeNull();
    });

    it("defaults to Wallet when the donor previously used crypto", () => {
      localStorage.setItem(PREFERRED_PAYMENT_METHOD_KEY, "crypto");
      renderModal("once");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    });

    it("persists the donor's preference when switching between Wallet and Card", () => {
      renderModal("once");
      fireEvent.click(screen.getByRole("button", { name: "Wallet" }));
      expect(localStorage.getItem(PREFERRED_PAYMENT_METHOD_KEY)).toBe("crypto");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Card" }));
      expect(localStorage.getItem(PREFERRED_PAYMENT_METHOD_KEY)).toBe("card");
      expect(screen.getByTestId("card-gift")).toBeTruthy();
    });

    it("keeps Card active and shows inline notice only after clicking Wallet when cryptoAvailable is false", () => {
      renderModal("once", false);
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(
        screen.queryByText(
          "Wallet donations haven't yet been set up for this charity. You can still give by card.",
        ),
      ).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Wallet" }));
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(screen.queryByTestId("wallet-once-form")).toBeNull();
      const notice = screen.getByRole("status");
      expect(notice.textContent).toContain(
        "Wallet donations haven't yet been set up for this charity. You can still give by card.",
      );

      fireEvent.click(screen.getByRole("button", { name: "Card" }));
      expect(
        screen.queryByText(
          "Wallet donations haven't yet been set up for this charity. You can still give by card.",
        ),
      ).toBeNull();
    });
  });

  describe("when a wallet IS connected", () => {
    beforeEach(() => {
      mockUseWeb3.mockReturnValue({
        isConnected: true,
        connect: jest.fn(),
        chainId: 8453,
        address: "0x1111111111111111111111111111111111111111",
        provider: null,
        signer: null,
        isConnecting: false,
        error: null,
        disconnect: jest.fn(),
        switchChain: jest.fn(),
      } as ReturnType<typeof useWeb3>);
    });

    it("defaults Give Once to Wallet even if prior preference was card", () => {
      localStorage.setItem(PREFERRED_PAYMENT_METHOD_KEY, "card");
      renderModal("once");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Card" })).toBeTruthy();
    });

    it("offers the card, and a way to another network, on a closed network", () => {
      jest.mocked(getDonationDeployment).mockReturnValue(null);
      renderModal("once");
      expect(screen.getByTestId("card-gift")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Wallet" }));
      expect(screen.getByTestId("network-notice")).toBeTruthy();
      expect(screen.queryByTestId("wallet-once-form")).toBeNull();
    });

    it("offers no monthly wallet gift while scheduled crypto gifts are closed", () => {
      renderModal("monthly");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
      expect(screen.queryByTestId("wallet-monthly-form")).toBeNull();
      expect(screen.queryByRole("button", { name: "Monthly" })).toBeNull();
    });

    it("opens the monthly schedule when scheduled crypto gifts are open", () => {
      isScheduledCryptoOpen.mockReturnValue(true);
      renderModal("monthly");
      expect(screen.getByTestId("wallet-monthly-form")).toBeTruthy();
    });

    it("drops monthly when moving from an open monthly card gift to the wallet", () => {
      isMonthlyCardCheckoutOpen.mockReturnValue(true);
      renderModal("monthly");
      fireEvent.click(screen.getByRole("button", { name: "Card" }));
      fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
      fireEvent.click(screen.getByRole("button", { name: "Wallet" }));
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    });
  });

  describe("availability fallbacks and dialog accessibility", () => {
    it("offers card only, with no wallet choice, while no network takes crypto", () => {
      jest.mocked(isCryptoGivingOpen).mockReturnValue(false);
      (window as Window & { ethereum?: unknown }).ethereum = {
        isMetaMask: true,
      };
      renderModal("once");
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Wallet" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Pay with Crypto / Wallet" }),
      ).toBeNull();
    });

    it("shows the card step's notice, not a wallet form, when nothing is open", () => {
      jest.mocked(isCryptoGivingOpen).mockReturnValue(false);
      isCardCheckoutOpen.mockReturnValue(false);
      renderModal("once");
      expect(screen.getByTestId("card-gift")).toBeTruthy();
      expect(screen.queryByTestId("wallet-once-form")).toBeNull();
      expect(screen.queryByRole("button", { name: "Wallet" })).toBeNull();
    });

    it("opens on the wallet while card gifts are switched off", () => {
      isCardCheckoutOpen.mockReturnValueOnce(false);
      renderModal("once");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
      expect(screen.queryByTestId("card-gift")).toBeNull();
    });

    it("opens on the wallet when the page has no charity or fund for a card gift", () => {
      renderModal("once", true, "1");
      expect(screen.getByTestId("wallet-once-form")).toBeTruthy();
    });

    it("exposes accessible dialog ARIA, 44x44px close button, and single vertical scroll container", () => {
      renderModal("once");
      const dialog = screen.getByRole("dialog");
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      const titleId = dialog.getAttribute("aria-labelledby");
      expect(titleId).toBeTruthy();
      const heading = titleId ? document.getElementById(titleId) : null;
      expect(heading?.tagName).toBe("H2");

      expect(dialog.parentElement?.className).toContain("overflow-hidden");
      expect(dialog.parentElement?.className).not.toContain("overflow-y-auto");

      const closeBtn = screen.getByRole("button", { name: /close/i });
      expect(closeBtn.className).toContain("h-11");
      expect(closeBtn.className).toContain("w-11");
    });

    it("closes on Escape key unless a nested wallet modal is open above it", () => {
      const onClose = jest.fn();
      render(
        <DonationModal
          charityName="Test Charity"
          charityAddress="0x0000000000000000000000000000000000000001"
          charityId="5f34f923-b0d4-4c53-ae2b-b34df5131ac2"
          frequency="once"
          onClose={onClose}
        />,
      );

      const nestedHeading = document.createElement("h3");
      nestedHeading.id = "wallet-modal-title";
      document.body.appendChild(nestedHeading);

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).not.toHaveBeenCalled();

      nestedHeading.remove();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
