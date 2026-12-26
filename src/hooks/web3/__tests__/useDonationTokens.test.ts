import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { act, renderHook, waitFor } from "@testing-library/react";
import { ZeroAddress } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";
import { usePlatformConfig } from "@/hooks/usePlatformConfig";
import { getDonationDeployment } from "@/config/contracts";
import { ETHEREUM_TOKENS } from "@/config/tokens";

const mockUseContract =
  jest.fn<() => { contract: unknown; deployment: unknown }>();
jest.unstable_mockModule("@/hooks/web3/useContract", () => ({
  useContract: mockUseContract,
}));
const { useDonationTokens } = await import("../useDonationTokens");
const { useAcceptedTokens } = await import("../useAcceptedTokens");
const { useCharityRegistration } = await import("../useCharityRegistration");

const ETHEREUM = 1;
const SEPOLIA = 11155111;
const CHARITY = "0x3333333333333333333333333333333333333333";
const USDC = ETHEREUM_TOKENS.find((token) => token.symbol === "USDC");
const WETH = ETHEREUM_TOKENS.find((token) => token.symbol === "WETH");

/**
 * Connect the wallet to a chain that uses the given donation contract.
 * @param chainId - Connected chain
 * @param version - Donation contract on that chain
 * @param enabled - Token addresses DonationV3 accepts
 * @param paused - Reads the contract's paused flag
 * @returns The tokenConfigs stub
 */
function connect(
  chainId: number,
  version: "legacy" | "v3",
  enabled: string[] = [],
  paused: () => Promise<boolean> = () => Promise.resolve(false),
): jest.Mock {
  jest
    .mocked(useWeb3)
    .mockReturnValue({ chainId } as ReturnType<typeof useWeb3>);
  const deployment = { version, address: CHARITY, chainId };
  jest.mocked(getDonationDeployment).mockReturnValue(deployment);
  const tokenConfigs = jest.fn((token: string) =>
    Promise.resolve({
      enabled: enabled.includes(token),
      perTxCap: 100n,
      dailyCap: 500n,
      dailyWindowStart: 0n,
      dailyVolume: 0n,
      minDonation: 1n,
    }),
  );
  const functions: Record<string, unknown> = {
    paused,
    tokenConfigs,
    acceptedTokens: () => Promise.resolve(true),
  };
  mockUseContract.mockReturnValue({
    contract: { getFunction: (name: string) => functions[name] },
    deployment,
  });
  return tokenConfigs as unknown as jest.Mock;
}

/**
 * Set the admin's token list.
 * @param supportedTokens - Enabled symbols, or null while it is unknown
 */
function setAdminTokens(supportedTokens: string[] | null): void {
  jest.mocked(usePlatformConfig).mockReturnValue({
    supportedNetworks: null,
    supportedTokens,
    loading: false,
  } as ReturnType<typeof usePlatformConfig>);
}

/**
 * Symbols the hook offers.
 * @param current - Hook result
 * @returns Token symbols
 */
function symbols(current: ReturnType<typeof useDonationTokens>): string[] {
  return current.tokens.map((token) => token.symbol);
}

beforeEach(() => {
  setAdminTokens(null);
});

describe("useDonationTokens", () => {
  it("offers the admin's ERC-20 tokens with the current contract", () => {
    setAdminTokens(["ETH", "WETH", "USDC"]);
    connect(ETHEREUM, "legacy");
    const { result } = renderHook(() => useDonationTokens());
    expect(symbols(result.current).sort()).toEqual(["USDC", "WETH"]);
    expect(result.current.usesV3).toBe(false);
    expect(result.current.getLimits(result.current.tokens[0])).toBeNull();
  });

  it("offers only what DonationV3 accepts, with its limits", async () => {
    connect(ETHEREUM, "v3", [ZeroAddress, USDC?.address ?? ""]);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() =>
      expect(symbols(result.current)).toEqual(["ETH", "USDC"]),
    );
    expect(result.current.getLimits(result.current.tokens[1])).toEqual({
      enabled: true,
      minDonation: 1n,
      perTxCap: 100n,
      dailyRemaining: 500n,
    });
  });

  it("shows one ETH option when both ETH and WETH are accepted", async () => {
    connect(ETHEREUM, "v3", [ZeroAddress, WETH?.address ?? ""]);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(symbols(result.current)).toEqual(["ETH"]));
  });

  it("keeps WETH, which wraps ETH, when ETH itself is not accepted", async () => {
    connect(ETHEREUM, "v3", [WETH?.address ?? ""]);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(symbols(result.current)).toEqual(["WETH"]));
  });

  it("does not apply the admin list to testnets", async () => {
    setAdminTokens(["USDC"]);
    connect(SEPOLIA, "v3", [ZeroAddress]);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(symbols(result.current)).toEqual(["ETH"]));
  });

  it("reports a paused contract", async () => {
    connect(ETHEREUM, "v3", [ZeroAddress], () => Promise.resolve(true));
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(result.current.paused).toBe(true));
  });

  it("offers every configured currency when the contract cannot be read", async () => {
    const paused = jest.fn(() => Promise.reject(new Error("rpc down")));
    connect(ETHEREUM, "v3", [], paused);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(paused).toHaveBeenCalled());
    expect(symbols(result.current)).toContain("ETH");
    expect(symbols(result.current)).toContain("USDC");
    expect(result.current.paused).toBe(false);
  });

  it("reads the limits again on refresh", async () => {
    const tokenConfigs = connect(ETHEREUM, "v3", [ZeroAddress]);
    const { result } = renderHook(() => useDonationTokens());
    await waitFor(() => expect(symbols(result.current)).toEqual(["ETH"]));
    const reads = tokenConfigs.mock.calls.length;
    act(() => result.current.refresh());
    await waitFor(() =>
      expect(tokenConfigs.mock.calls.length).toBeGreaterThan(reads),
    );
  });
});

describe("other hooks on DonationV3", () => {
  it("reads token acceptance from the DonationV3 list", async () => {
    connect(ETHEREUM, "v3", [ZeroAddress]);
    const { result } = renderHook(() => useAcceptedTokens(USDC?.address));
    await waitFor(() => expect(result.current.isAccepted).toBe(false));
  });

  it("reads token acceptance from the current contract", async () => {
    connect(ETHEREUM, "legacy");
    const { result } = renderHook(() => useAcceptedTokens(USDC?.address));
    await waitFor(() => expect(result.current.isAccepted).toBe(true));
  });

  it("explains that registration goes through the timelock", async () => {
    connect(ETHEREUM, "v3");
    jest.mocked(useWeb3).mockReturnValue({
      chainId: ETHEREUM,
      address: CHARITY,
    } as ReturnType<typeof useWeb3>);
    const { result } = renderHook(() => useCharityRegistration());
    await act(async () => {
      await result.current.registerCharity(CHARITY).catch(() => null);
    });
    expect(result.current.error).toContain("72-hour timelock");
  });
});
