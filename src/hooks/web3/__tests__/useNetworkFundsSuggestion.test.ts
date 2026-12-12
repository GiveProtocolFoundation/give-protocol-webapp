import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";
import { useNetworkFundsSuggestion } from "../useNetworkFundsSuggestion";
import { useWeb3 } from "@/contexts/Web3Context";
import { useChain } from "@/contexts/ChainContext";
import { usePlatformConfig } from "@/hooks/usePlatformConfig";
import type { ChainBalanceReader } from "@/services/walletFundsScanner";

const DONOR = "0x1111111111111111111111111111111111111111";
const ETHEREUM = 1;
const BASE = 8453;
const ARBITRUM = 42161;
const BASE_SEPOLIA = 84532;

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseChain = jest.mocked(useChain);
const mockUsePlatformConfig = jest.mocked(usePlatformConfig);

/**
 * Minimal chain entry for the mocked chain context.
 * @param id - Chain id
 * @param isTestnet - Whether the chain is a testnet
 * @returns Chain-like object
 */
function chain(id: number, isTestnet = false): Record<string, unknown> {
  return { id, chainType: "evm", isTestnet, name: `Chain ${id}` };
}

/**
 * Point the mocked contexts at a connected wallet.
 * @param chainId - Connected chain
 */
function connectOn(chainId: number): void {
  mockUseWeb3.mockReturnValue({
    address: DONOR,
    chainId,
    isConnected: true,
    switchChain: jest.fn(),
  } as unknown as ReturnType<typeof useWeb3>);
}

beforeEach(() => {
  mockUseChain.mockReturnValue({
    availableChains: [
      chain(ETHEREUM),
      chain(BASE),
      chain(ARBITRUM),
      chain(BASE_SEPOLIA, true),
      { id: 101, chainType: "solana", isTestnet: false },
    ],
  } as unknown as ReturnType<typeof useChain>);
  mockUsePlatformConfig.mockReturnValue({
    supportedNetworks: null,
    supportedTokens: null,
    loading: false,
  } as unknown as ReturnType<typeof usePlatformConfig>);
});

describe("useNetworkFundsSuggestion", () => {
  it("stays idle when no wallet is connected", () => {
    mockUseWeb3.mockReturnValue({
      address: null,
      chainId: null,
      isConnected: false,
    } as unknown as ReturnType<typeof useWeb3>);
    const read = jest.fn<ChainBalanceReader>();
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    expect(result.current.status).toBe("idle");
    expect(read).not.toHaveBeenCalled();
  });

  it("reports funds here and does not scan other networks", async () => {
    connectOn(ETHEREUM);
    const read = jest.fn<ChainBalanceReader>(() =>
      Promise.resolve({ USDC: 20 }),
    );
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(result.current.status).toBe("fundedHere"));
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toBe(ETHEREUM);
  });

  it("suggests mainnets with funds when the current one is empty", async () => {
    connectOn(ETHEREUM);
    const read = jest.fn<ChainBalanceReader>((chainId) =>
      Promise.resolve(chainId === BASE ? { USDC: 40 } : {}),
    );
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(result.current.status).toBe("suggest"));
    expect(result.current.suggestions.map((s) => s.chainId)).toEqual([BASE]);
    const scanned = read.mock.calls.map((c) => c[0]);
    // Never offers a testnet or a non-EVM chain to a mainnet donor.
    expect(scanned).not.toContain(BASE_SEPOLIA);
    expect(scanned).not.toContain(101);
  });

  it("reports nothing found, with the networks that could not be checked", async () => {
    connectOn(ETHEREUM);
    const read = jest.fn<ChainBalanceReader>((chainId) => {
      if (chainId === ARBITRUM) return Promise.reject(new Error("rpc down"));
      return Promise.resolve({});
    });
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(result.current.status).toBe("noneFound"));
    expect(result.current.failedChainIds).toEqual([ARBITRUM]);
  });

  it("stays quiet when the current network cannot be read", async () => {
    connectOn(ETHEREUM);
    const read = jest.fn<ChainBalanceReader>(() =>
      Promise.reject(new Error("rpc down")),
    );
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(read).toHaveBeenCalled());
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("limits suggestions to testnets when the donor is on a testnet", async () => {
    connectOn(BASE_SEPOLIA);
    const read = jest.fn<ChainBalanceReader>(() => Promise.resolve({}));
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(result.current.status).toBe("noneFound"));
    const scanned = read.mock.calls.map((c) => c[0]);
    expect(scanned).toEqual([BASE_SEPOLIA]);
  });

  it("uses the admin-enabled token list", async () => {
    connectOn(ETHEREUM);
    mockUsePlatformConfig.mockReturnValue({
      supportedNetworks: null,
      supportedTokens: ["USDC"],
      loading: false,
    } as unknown as ReturnType<typeof usePlatformConfig>);
    const read = jest.fn<ChainBalanceReader>(() =>
      Promise.resolve({ USDC: 5 }),
    );
    const { result } = renderHook(() => useNetworkFundsSuggestion(read));
    await waitFor(() => expect(result.current.status).toBe("fundedHere"));
    expect(read.mock.calls[0][2].map((t) => t.symbol)).toEqual(["USDC"]);
  });
});
