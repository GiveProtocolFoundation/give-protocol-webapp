import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import { getDonationDeployment } from "@/config/contracts";
import { WalletNetworkNotice } from "../WalletNetworkNotice";

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseChain = jest.mocked(useChain);
let mockSwitchChain: jest.Mock;

const BASE = { id: 8453, name: "Base" };
const OPTIMISM = { id: 10, name: "Optimism" };

/** Make a listed network take no donations. */
function closeNetwork(closedId: number) {
  jest
    .mocked(getDonationDeployment)
    .mockImplementation((chainId) =>
      chainId === closedId || chainId === undefined
        ? null
        : { version: "v3", address: "0x1", chainId },
    );
}

/**
 * Set the wallet's network and the network picked at connect.
 * @param walletChainId - Network the wallet is on, or null when unknown
 * @param pickedChainId - Network picked when connecting
 */
function setNetworks(walletChainId: number | null, pickedChainId: number) {
  mockUseWeb3.mockReturnValue({
    chainId: walletChainId,
    switchChain: mockSwitchChain,
  } as unknown as ReturnType<typeof useWeb3>);
  mockUseChain.mockReturnValue({
    selectedChainId: pickedChainId,
    availableChains: [BASE, OPTIMISM],
  } as unknown as ReturnType<typeof useChain>);
}

beforeEach(() => {
  mockSwitchChain = jest.fn(() => Promise.resolve());
  closeNetwork(0);
});

describe("WalletNetworkNotice", () => {
  it("renders nothing until the wallet's network is known", () => {
    setNetworks(null, 8453);
    const { container } = render(<WalletNetworkNotice />);
    expect(container.firstChild).toBeNull();
  });

  it("names the wallet's network with no switch when it matches the pick", () => {
    setNetworks(8453, 8453);
    render(<WalletNetworkNotice />);
    expect(screen.getByText("Your wallet is on Base.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers a switch to the picked network when the wallet is elsewhere", async () => {
    setNetworks(10, 8453);
    render(<WalletNetworkNotice />);
    expect(
      screen.getByText(
        "Your wallet is on Optimism, but you picked Base when you connected.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Switch to Base/ }));
    expect(
      screen.getByText(/Approve the switch in your wallet app/),
    ).toBeTruthy();
    await waitFor(() => expect(mockSwitchChain).toHaveBeenCalledWith(8453));
  });

  it("says when the wallet's network is not supported", () => {
    setNetworks(1, 8453);
    render(<WalletNetworkNotice />);
    expect(
      screen.getByText(/Ethereum, which Give Protocol does not support/),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Switch to Base/ })).toBeTruthy();
  });

  it("explains when the wallet refuses to switch", async () => {
    mockSwitchChain = jest.fn(() => Promise.reject(new Error("rejected")));
    setNetworks(10, 8453);
    render(<WalletNetworkNotice />);
    fireEvent.click(screen.getByRole("button", { name: /Switch to Base/ }));
    expect(
      await screen.findByText(/You can switch in your wallet app instead/),
    ).toBeTruthy();
  });

  it("sends a donor on a closed network to one that takes donations", async () => {
    closeNetwork(BASE.id);
    setNetworks(BASE.id, BASE.id);
    render(<WalletNetworkNotice />);
    expect(
      screen.getByText(/Base, which Give Protocol does not support/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Switch to Optimism/ }));
    await waitFor(() =>
      expect(mockSwitchChain).toHaveBeenCalledWith(OPTIMISM.id),
    );
  });

  it("never offers a closed network", () => {
    closeNetwork(BASE.id);
    setNetworks(OPTIMISM.id, BASE.id);
    render(<WalletNetworkNotice />);
    expect(screen.getByText("Your wallet is on Optimism.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
