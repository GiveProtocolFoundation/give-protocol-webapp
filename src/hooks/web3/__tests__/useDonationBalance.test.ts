import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { renderHook, waitFor } from "@testing-library/react";
import {
  useDonationBalance,
  V3_FLOW_GAS_UNITS,
  WRAP_FLOW_GAS_UNITS,
} from "../useDonationBalance";
import { useWeb3 } from "@/contexts/Web3Context";
import { useTokenBalance } from "@/hooks/web3/useTokenBalance";
import { getDonationDeployment } from "@/config/contracts";
import { ETHEREUM_TOKENS } from "@/config/tokens";

const DONOR = "0x1111111111111111111111111111111111111111";
const ONE = 10n ** 18n;
const GWEI = 10n ** 9n;

const WETH = ETHEREUM_TOKENS.find((t) => t.symbol === "WETH");
const ETH = ETHEREUM_TOKENS.find((token) => token.isNative);
const USDC = ETHEREUM_TOKENS.find((t) => t.symbol === "USDC");

const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseTokenBalance = jest.mocked(useTokenBalance);

/**
 * Connect the mocked wallet on Ethereum with a given native balance.
 * @param getBalance - Native balance lookup
 * @param getFeeData - Fee data lookup
 */
function connect(
  getBalance: () => Promise<bigint>,
  getFeeData: () => Promise<unknown> = () =>
    Promise.resolve({
      maxFeePerGas: 10n * GWEI,
    }),
): void {
  mockUseWeb3.mockReturnValue({
    address: DONOR,
    chainId: 1,
    isConnected: true,
    provider: {
      getBalance: jest.fn(getBalance),
      getFeeData: jest.fn(getFeeData),
    },
  } as unknown as ReturnType<typeof useWeb3>);
}

beforeEach(() => {
  mockUseTokenBalance.mockReturnValue({
    balance: 0.1,
    isLoading: false,
  } as ReturnType<typeof useTokenBalance>);
});

describe("useDonationBalance", () => {
  it("adds wrappable native ETH, minus a gas reserve, to the ETH option", async () => {
    connect(() => Promise.resolve(ONE));
    const { result } = renderHook(() => useDonationBalance(WETH ?? null));
    await waitFor(() => expect(result.current.nativeBalance).toBe(1));
    const reserve = Number(10n * GWEI * WRAP_FLOW_GAS_UNITS) / 1e18;
    expect(result.current.canWrapNative).toBe(true);
    expect(result.current.gasReserve).toBeCloseTo(reserve);
    expect(result.current.balance).toBeCloseTo(0.1 + 1 - reserve);
    expect(result.current.tokenBalance).toBe(0.1);
  });

  it("keeps no reserve when fee data is unavailable", async () => {
    connect(
      () => Promise.resolve(ONE),
      () => Promise.reject(new Error("no fee data")),
    );
    const { result } = renderHook(() => useDonationBalance(WETH ?? null));
    await waitFor(() => expect(result.current.nativeBalance).toBe(1));
    expect(result.current.gasReserve).toBe(0);
  });

  it("falls back to the WETH balance when native balance fails", async () => {
    connect(() => Promise.reject(new Error("rpc down")));
    const { result } = renderHook(() => useDonationBalance(WETH ?? null));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.balance).toBe(0.1);
    expect(result.current.nativeBalance).toBeNull();
  });

  it("uses only the token balance for other tokens", () => {
    connect(() => Promise.resolve(ONE));
    const { result } = renderHook(() => useDonationBalance(USDC ?? null));
    expect(result.current.canWrapNative).toBe(false);
    expect(result.current.balance).toBe(0.1);
    expect(result.current.nativeBalance).toBeNull();
  });

  it("counts native ETH once, minus the DonationV3 gas reserve", async () => {
    jest.mocked(getDonationDeployment).mockReturnValue({
      version: "v3",
      address: DONOR,
      chainId: 1,
    });
    mockUseTokenBalance.mockReturnValue({
      balance: 1,
      isLoading: false,
    } as ReturnType<typeof useTokenBalance>);
    connect(() => Promise.resolve(ONE));
    const { result } = renderHook(() => useDonationBalance(ETH ?? null));
    await waitFor(() => expect(result.current.nativeBalance).toBe(1));
    const reserve = Number(10n * GWEI * V3_FLOW_GAS_UNITS) / 1e18;
    expect(result.current.canWrapNative).toBe(false);
    expect(result.current.balance).toBeCloseTo(1 - reserve);
  });
});
