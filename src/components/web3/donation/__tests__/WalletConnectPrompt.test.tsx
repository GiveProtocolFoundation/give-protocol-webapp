import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { WalletModal } from "@/components/web3/WalletModal/WalletModal";
import { WalletConnectPrompt } from "../WalletConnectPrompt";
import { DonationForm } from "../DonationForm";

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseMultiChain = jest.mocked(useMultiChainContext);
// Retrieve __walletModalRef exported alongside WalletModal by walletModalMock
import * as WalletModalModule from "@/components/web3/WalletModal/WalletModal";
const walletModalRef = (
  WalletModalModule as unknown as {
    __walletModalRef: {
      onConnect: ((w: unknown, chainType: string) => Promise<void>) | null;
    };
  }
).__walletModalRef;
void WalletModal;

describe("WalletConnectPrompt and disconnected DonationForm (P0-2)", () => {
  const mockMultiChainConnect = jest.fn<() => Promise<void>>();
  const mockLegacyWeb3Connect = jest.fn<() => Promise<void>>();

  beforeEach(() => {
    jest.clearAllMocks();
    mockMultiChainConnect.mockResolvedValue(undefined);
    mockUseMultiChain.mockReturnValue({
      wallet: null,
      accounts: [],
      activeAccount: null,
      activeChainType: "evm",
      isConnected: false,
      isConnecting: false,
      error: null,
      connect: mockMultiChainConnect,
      disconnect: jest.fn(),
      switchAccount: jest.fn(),
      switchChainType: jest.fn(),
      switchChain: jest.fn(),
      clearError: jest.fn(),
    } as unknown as ReturnType<typeof useMultiChainContext>);

    mockUseWeb3.mockReturnValue({
      isConnected: false,
      connect: mockLegacyWeb3Connect,
      chainId: 8453,
      address: null,
      provider: null,
      signer: null,
      isConnecting: false,
      error: null,
      disconnect: jest.fn(),
      switchChain: jest.fn(),
    } as ReturnType<typeof useWeb3>);
  });

  it("opens WalletModal instead of calling legacy window.ethereum connect() when disconnected", () => {
    render(
      <DonationForm
        charityAddress="0x0000000000000000000000000000000000000001"
        charityName="Test Charity"
      />,
    );

    expect(
      screen.getByText("Connect your wallet to donate"),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("wallet-modal")).toBeNull();

    const connectBtn = screen.getByRole("button", { name: "Connect Wallet" });
    expect(connectBtn.className).toContain("min-h-[48px]");
    fireEvent.click(connectBtn);

    expect(mockLegacyWeb3Connect).not.toHaveBeenCalled();
    expect(screen.getByTestId("wallet-modal")).toBeInTheDocument();
  });

  it("connects via MultiChainContext and closes WalletModal when a wallet is selected", async () => {
    render(<WalletConnectPrompt message="Connect your wallet to donate" />);

    fireEvent.click(screen.getByRole("button", { name: "Connect Wallet" }));
    fireEvent.click(screen.getByTestId("wallet-option-MetaMask"));

    await waitFor(() => {
      expect(mockMultiChainConnect).toHaveBeenCalledWith(
        expect.objectContaining({ name: "MetaMask" }),
        "evm",
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId("wallet-modal")).toBeNull();
    });
  });

  it("renders an inline error alert when wallet connection fails", async () => {
    mockMultiChainConnect.mockRejectedValueOnce(
      new Error("WalletConnect session timed out"),
    );

    render(<WalletConnectPrompt message="Connect your wallet to donate" />);
    fireEvent.click(screen.getByRole("button", { name: "Connect Wallet" }));

    await act(async () => {
      await expect(
        walletModalRef.onConnect?.({ name: "MetaMask" }, "evm"),
      ).rejects.toThrow("WalletConnect session timed out");
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "WalletConnect session timed out",
    );
  });

  it("shows EVM-network guidance when a non-EVM wallet is active", () => {
    mockUseMultiChain.mockReturnValue({
      wallet: null,
      accounts: [],
      activeAccount: null,
      activeChainType: "solana",
      isConnected: true,
      isConnecting: false,
      error: null,
      connect: mockMultiChainConnect,
      disconnect: jest.fn(),
      switchAccount: jest.fn(),
      switchChainType: jest.fn(),
      switchChain: jest.fn(),
      clearError: jest.fn(),
    } as unknown as ReturnType<typeof useMultiChainContext>);

    render(<WalletConnectPrompt message="Connect your wallet to donate" />);

    expect(screen.getByRole("status").textContent).toContain(
      "On-chain donations require an EVM network",
    );
  });
});
