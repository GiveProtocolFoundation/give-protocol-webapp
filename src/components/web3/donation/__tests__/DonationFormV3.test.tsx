/**
 * The donation form on networks that use DonationV3.
 */
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useDonation, DonationType } from "@/hooks/web3/useDonation";
import { ETHEREUM_TOKENS, type TokenConfig } from "@/config/tokens";
import type { DonationTokens } from "@/hooks/web3/useDonationTokens";

const mockUseDonationTokens = jest.fn<() => DonationTokens>();
jest.unstable_mockModule("@/hooks/web3/useDonationTokens", () => ({
  useDonationTokens: mockUseDonationTokens,
}));
jest.unstable_mockModule("@/hooks/web3/useDonationBalance", () => ({
  /** A donor with plenty of balance. */
  useDonationBalance: () => ({
    balance: 1000,
    tokenBalance: 1000,
    nativeBalance: null,
    gasReserve: 0,
    canWrapNative: false,
    isLoading: false,
  }),
}));
const { DonationForm } = await import("../DonationForm");

const CHARITY = "0x3333333333333333333333333333333333333333";
const LIMITS = {
  enabled: true,
  minDonation: 10n ** 15n,
  perTxCap: 10n ** 16n,
  dailyRemaining: 8n * 10n ** 15n,
};
const ETH = ETHEREUM_TOKENS.filter((token) => token.isNative);
const donate = jest.fn(() => Promise.resolve());
const refresh = jest.fn();

/**
 * Render the form for a contract in the given state.
 * @param tokens - Currencies the contract takes
 * @param paused - Whether it is paused
 * @param limits - Limits for every currency
 */
function renderForm(
  tokens: TokenConfig[],
  paused = false,
  limits = LIMITS,
): void {
  mockUseDonationTokens.mockReturnValue({
    tokens,
    getLimits: () => (tokens.length > 0 ? limits : null),
    usesV3: true,
    paused,
    refresh,
  });
  render(<DonationForm charityAddress={CHARITY} charityName="Test Charity" />);
  fireEvent.click(screen.getByRole("checkbox"));
}

/**
 * Type a donation amount.
 * @param value - Amount as typed
 */
function typeAmount(value: string): void {
  fireEvent.change(screen.getByLabelText("Donation Amount"), {
    target: { value },
  });
}

/**
 * The form's submit button.
 * @returns The button element
 */
function submitButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(
    "button[type=submit]",
  );
  if (!button) throw new Error("No submit button");
  return button;
}

beforeEach(() => {
  jest.mocked(useWeb3).mockReturnValue({
    isConnected: true,
    chainId: 1,
    address: "0x1111111111111111111111111111111111111111",
    provider: null,
  } as unknown as ReturnType<typeof useWeb3>);
  jest.mocked(useDonation).mockReturnValue({
    donate,
    loading: false,
    approving: false,
    wrapping: false,
    error: null,
  } as unknown as ReturnType<typeof useDonation>);
});

describe("DonationForm on DonationV3", () => {
  it("shows the minimum and maximum, and no approval step for ETH", () => {
    renderForm(ETH);
    expect(
      screen.getByText("Minimum 0.001 ETH, maximum 0.01 ETH per donation."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/exact donation amount/)).toBeNull();
  });

  it.each([
    ["0.0005", /minimum donation is 0\.001 ETH/],
    ["0.02", /maximum per donation is 0\.01 ETH/],
    ["0.009", /0\.008 ETH of it is left/],
  ])("explains why %s ETH is refused", (value, message) => {
    renderForm(ETH);
    typeAmount(value);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(submitButton()).toBeDisabled();
  });

  it("donates ETH directly and reads the limits again", async () => {
    renderForm(ETH);
    typeAmount("0.005");
    fireEvent.click(submitButton());
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(donate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: "0.005",
        type: DonationType._NATIVE,
        tokenSymbol: "ETH",
      }),
    );
  });

  it("reports the amount sent, without decimals the token cannot carry", async () => {
    const usdc = ETHEREUM_TOKENS.filter((token) => token.symbol === "USDC");
    renderForm(usdc, false, { ...LIMITS, minDonation: 1n });
    typeAmount("10.12345678");
    fireEvent.click(submitButton());
    expect(
      await screen.findAllByText("Successfully donated 10.123456 USDC!"),
    ).not.toHaveLength(0);
    expect(donate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: "10.123456" }),
    );
  });

  it("blocks donations while the contract is paused", () => {
    renderForm(ETH, true);
    typeAmount("0.005");
    expect(screen.getByRole("alert")).toHaveTextContent(/paused/);
    expect(submitButton()).toBeDisabled();
  });

  it("says so when the contract takes no currency here", () => {
    renderForm([]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /No currencies are open/,
    );
    expect(submitButton()).toBeDisabled();
  });
});
