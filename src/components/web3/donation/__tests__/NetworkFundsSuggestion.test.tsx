import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import type { ChainFunds } from "@/services/walletFundsScanner";
import type { NetworkFundsSuggestion as Suggestion } from "@/hooks/web3/useNetworkFundsSuggestion";

const mockUseSuggestion = jest.fn<() => Suggestion>();
jest.unstable_mockModule("@/hooks/web3/useNetworkFundsSuggestion", () => ({
  useNetworkFundsSuggestion: mockUseSuggestion,
}));
const { NetworkFundsSuggestion } = await import("../NetworkFundsSuggestion");

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseChain = jest.mocked(useChain);
let mockSwitchChain: jest.Mock;
let mockSelectChain: jest.Mock;

const BASE_FUNDS: ChainFunds = {
  chainId: 8453,
  chainName: "Base",
  hasGas: false,
  balances: [
    {
      token: {
        symbol: "WETH",
        name: "Wrapped Ether",
        address: "0x4200000000000000000000000000000000000006",
        decimals: 18,
        coingeckoId: "ethereum",
        icon: "",
        isNative: false,
      },
      displaySymbol: "ETH",
      balance: 0.05,
    },
  ],
};

beforeEach(() => {
  mockSwitchChain = jest.fn(() => Promise.resolve());
  mockSelectChain = jest.fn();
  mockUseChain.mockReturnValue({
    selectChain: mockSelectChain,
  } as unknown as ReturnType<typeof useChain>);
  mockUseWeb3.mockReturnValue({
    chainId: 1,
    switchChain: mockSwitchChain,
  } as unknown as ReturnType<typeof useWeb3>);
});

describe("NetworkFundsSuggestion", () => {
  it("renders nothing while checking or when funds are on this network", () => {
    mockUseSuggestion.mockReturnValue({
      status: "fundedHere",
      suggestions: [],
      failedChainIds: [],
    });
    const { container } = render(<NetworkFundsSuggestion />);
    expect(container.firstChild).toBeNull();
  });

  it("lists networks with funds, labelled ETH, with a gas note", () => {
    mockUseSuggestion.mockReturnValue({
      status: "suggest",
      suggestions: [BASE_FUNDS],
      failedChainIds: [42161],
    });
    render(<NetworkFundsSuggestion />);
    expect(screen.getByText(/Ethereum/)).toBeTruthy();
    expect(screen.getByText(/0\.05 ETH/)).toBeTruthy();
    expect(screen.getByText(/network fees/)).toBeTruthy();
    expect(screen.getByText(/could not be checked/)).toBeTruthy();
  });

  it("switches network with one tap", async () => {
    mockUseSuggestion.mockReturnValue({
      status: "suggest",
      suggestions: [BASE_FUNDS],
      failedChainIds: [],
    });
    render(<NetworkFundsSuggestion />);
    fireEvent.click(screen.getByRole("button", { name: /Switch to Base/ }));
    await waitFor(() => expect(mockSwitchChain).toHaveBeenCalledWith(8453));
    await waitFor(() => expect(mockSelectChain).toHaveBeenCalledWith(8453));
  });

  it("explains when the wallet refuses to switch", async () => {
    mockSwitchChain.mockImplementation(() =>
      Promise.reject(new Error("User rejected")),
    );
    mockUseSuggestion.mockReturnValue({
      status: "suggest",
      suggestions: [BASE_FUNDS],
      failedChainIds: [],
    });
    render(<NetworkFundsSuggestion />);
    fireEvent.click(screen.getByRole("button", { name: /Switch to Base/ }));
    await waitFor(() =>
      expect(screen.getByText(/did not switch networks/)).toBeTruthy(),
    );
  });

  it("says when no supported network has funds", () => {
    mockUseSuggestion.mockReturnValue({
      status: "noneFound",
      suggestions: [],
      failedChainIds: [10],
    });
    render(<NetworkFundsSuggestion />);
    expect(screen.getByText(/could not find funds/)).toBeTruthy();
    expect(screen.getByText(/could not be checked/)).toBeTruthy();
  });
});
