import {
  jest,
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { renderHook, act } from "@testing-library/react";
import { useWeb3 } from "@/contexts/Web3Context";
import { useMultiChainContext } from "@/contexts/MultiChainContext";
import { detectBrowserWallet, useWalletDetection } from "../useWalletDetection";

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseMultiChain = jest.mocked(useMultiChainContext);

describe("useWalletDetection", () => {
  const originalEthereum = (window as Window & { ethereum?: unknown }).ethereum;

  beforeEach(() => {
    jest.clearAllMocks();
    delete (window as Window & { ethereum?: unknown }).ethereum;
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

  it("reports neither connected nor detected when no wallet exists", () => {
    expect(detectBrowserWallet()).toBe(false);
    const { result } = renderHook(() => useWalletDetection());
    expect(result.current).toEqual({
      isWalletConnected: false,
      isWalletDetected: false,
    });
  });

  it("detects window.ethereum synchronously", () => {
    (window as Window & { ethereum?: unknown }).ethereum = { isMetaMask: true };
    expect(detectBrowserWallet()).toBe(true);
    const { result } = renderHook(() => useWalletDetection());
    expect(result.current).toEqual({
      isWalletConnected: false,
      isWalletDetected: true,
    });
  });

  it("detects an EIP-6963 provider synchronously without window.ethereum", () => {
    /** Simulates an EIP-6963 wallet extension responding to requestProvider. */
    const handleRequest = () => {
      window.dispatchEvent(new CustomEvent("eip6963:announceProvider"));
    };
    window.addEventListener("eip6963:requestProvider", handleRequest);

    try {
      expect(detectBrowserWallet()).toBe(true);
      const { result } = renderHook(() => useWalletDetection());
      expect(result.current.isWalletDetected).toBe(true);
    } finally {
      window.removeEventListener("eip6963:requestProvider", handleRequest);
    }
  });

  it("updates detection when a late EIP-6963 provider announces after mount", () => {
    const { result } = renderHook(() => useWalletDetection());
    expect(result.current.isWalletDetected).toBe(false);

    act(() => {
      window.dispatchEvent(new CustomEvent("eip6963:announceProvider"));
    });

    expect(result.current.isWalletDetected).toBe(true);
  });

  it("treats an active MultiChain/WalletConnect session as connected and detected", () => {
    mockUseMultiChain.mockReturnValue({
      wallet: null,
      accounts: [],
      activeAccount: null,
      activeChainType: "evm",
      isConnected: true,
      isConnecting: false,
      error: null,
      connect: jest.fn(),
      disconnect: jest.fn(),
      switchAccount: jest.fn(),
      switchChainType: jest.fn(),
      switchChain: jest.fn(),
      clearError: jest.fn(),
    } as unknown as ReturnType<typeof useMultiChainContext>);

    const { result } = renderHook(() => useWalletDetection());
    expect(result.current).toEqual({
      isWalletConnected: true,
      isWalletDetected: true,
    });
  });

  it("does not treat a Solana MultiChain session as a connected or detected EVM wallet", () => {
    mockUseMultiChain.mockReturnValue({
      wallet: null,
      accounts: [],
      activeAccount: null,
      activeChainType: "solana",
      isConnected: true,
      isConnecting: false,
      error: null,
      connect: jest.fn(),
      disconnect: jest.fn(),
      switchAccount: jest.fn(),
      switchChainType: jest.fn(),
      switchChain: jest.fn(),
      clearError: jest.fn(),
    } as unknown as ReturnType<typeof useMultiChainContext>);

    const { result } = renderHook(() => useWalletDetection());
    expect(result.current).toEqual({
      isWalletConnected: false,
      isWalletDetected: false,
    });
  });
});
