import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { renderHook, act } from "@testing-library/react";
import { Contract } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";

const mockUseContract = jest.fn<() => { contract: unknown }>();
jest.unstable_mockModule("@/hooks/web3/useContract", () => ({
  useContract: mockUseContract,
}));
const { useDonation, DonationType } =
  await import("@/hooks/web3/useDonation.real");

const DONOR = "0x1111111111111111111111111111111111111111";
const CHARITY = "0x3333333333333333333333333333333333333333";
const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const ONE = 10n ** 18n;

const mockContract = jest.mocked(Contract);
const mockUseWeb3 = jest.mocked(useWeb3);

interface TokenStub {
  balanceOf: jest.Mock;
  allowance: jest.Mock;
  approve: jest.Mock;
  deposit: jest.Mock;
}

const tx = (): { wait: () => Promise<null> } => ({
  wait: () => Promise.resolve(null),
});

/**
 * Set up the WETH token stub and the donation contract stub.
 * @param wethBalance - Donor's WETH balance
 * @param allowance - Current allowance for the donation contract
 * @returns Token stub and processDonation mock
 */
function setup(
  wethBalance: bigint,
  allowance: bigint,
): { token: TokenStub; processDonation: jest.Mock } {
  const token: TokenStub = {
    balanceOf: jest.fn(() => Promise.resolve(wethBalance)),
    allowance: jest.fn(() => Promise.resolve(allowance)),
    approve: jest.fn(() => Promise.resolve(tx())),
    deposit: jest.fn(() => Promise.resolve(tx())),
  };
  mockContract.mockImplementation(
    () =>
      ({
        ...token,
        decimals: jest.fn(() => Promise.resolve(18n)),
        interface: {
          encodeFunctionData: (name: string) => `0x${name}`,
        },
      }) as unknown as Contract,
  );
  const processDonation = jest.fn(() => Promise.resolve(tx()));
  const getCharityInfo = jest.fn(() =>
    Promise.resolve({ isRegistered: true, isActive: true }),
  );
  mockUseContract.mockReturnValue({
    contract: {
      getFunction: (name: string) =>
        name === "getCharityInfo" ? getCharityInfo : processDonation,
      interface: { encodeFunctionData: (name: string) => `0x${name}` },
    },
  });
  return { token, processDonation };
}

/**
 * Connect the mocked wallet, with or without EIP-5792 batching.
 * @param send - Provider send implementation
 */
function connect(send: (_method: string) => Promise<unknown>): void {
  mockUseWeb3.mockReturnValue({
    address: DONOR,
    signer: {},
    chainId: 1,
    provider: { send: jest.fn(send) },
  } as unknown as ReturnType<typeof useWeb3>);
}

const noBatch = (method: string): Promise<unknown> => {
  if (method === "wallet_getCapabilities") {
    return Promise.reject(new Error("unsupported"));
  }
  return Promise.resolve(null);
};

beforeEach(() => {
  mockContract.mockReset();
});

describe("useDonation wrap step for the ETH option", () => {
  it("wraps only the shortfall, then approves and donates WETH", async () => {
    const { token, processDonation } = setup(ONE / 5n, 0n);
    connect(noBatch);
    const { result } = renderHook(() => useDonation());

    await act(async () => {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "0.5",
        type: DonationType._TOKEN,
        _tokenAddress: WETH,
        wrapNativeIfNeeded: true,
      });
    });

    expect(token.deposit).toHaveBeenCalledWith({ value: (ONE * 3n) / 10n });
    expect(token.approve).toHaveBeenCalledWith(expect.any(String), ONE / 2n);
    expect(processDonation).toHaveBeenCalledWith(CHARITY, WETH, ONE / 2n, 0);
    expect(result.current.wrapping).toBe(false);
  });

  it("wraps without re-approving when the allowance already covers it", async () => {
    const { token, processDonation } = setup(0n, ONE);
    connect(noBatch);
    const { result } = renderHook(() => useDonation());

    await act(async () => {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "0.5",
        type: DonationType._TOKEN,
        _tokenAddress: WETH,
        wrapNativeIfNeeded: true,
      });
    });

    expect(token.deposit).toHaveBeenCalledWith({ value: ONE / 2n });
    expect(token.approve).not.toHaveBeenCalled();
    expect(processDonation).toHaveBeenCalled();
  });

  it("skips the wrap when WETH already covers the donation", async () => {
    const { token } = setup(ONE, 0n);
    connect(noBatch);
    const { result } = renderHook(() => useDonation());

    await act(async () => {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "0.5",
        type: DonationType._TOKEN,
        _tokenAddress: WETH,
        wrapNativeIfNeeded: true,
      });
    });

    expect(token.deposit).not.toHaveBeenCalled();
    expect(token.approve).toHaveBeenCalled();
  });

  it("never reads WETH balance or wraps for other tokens", async () => {
    const { token } = setup(0n, 0n);
    connect(noBatch);
    const { result } = renderHook(() => useDonation());

    await act(async () => {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "5",
        type: DonationType._TOKEN,
        _tokenAddress: WETH,
      });
    });

    expect(token.balanceOf).not.toHaveBeenCalled();
    expect(token.deposit).not.toHaveBeenCalled();
  });

  it("puts wrap, approve and donate in one batch when the wallet supports it", async () => {
    const { token, processDonation } = setup(0n, 0n);
    const sent: unknown[] = [];
    connect((method: string) => {
      if (method === "wallet_getCapabilities") {
        return Promise.resolve({ "0x1": { atomicBatch: true } });
      }
      if (method === "wallet_sendCalls") return Promise.resolve("bundle-1");
      if (method === "wallet_getCallsStatus") {
        return Promise.resolve({ status: "CONFIRMED" });
      }
      return Promise.resolve(null);
    });
    const provider = mockUseWeb3().provider as unknown as { send: jest.Mock };
    const { result } = renderHook(() => useDonation());

    await act(async () => {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "1",
        type: DonationType._TOKEN,
        _tokenAddress: WETH,
        wrapNativeIfNeeded: true,
      });
    });

    for (const call of provider.send.mock.calls) {
      if (call[0] === "wallet_sendCalls") sent.push(call[1]);
    }
    const batch = (
      sent[0] as Array<{ calls: Array<Record<string, string>> }>
    )[0].calls;
    expect(batch.map((c) => c.data)).toEqual([
      "0xdeposit",
      "0xapprove",
      "0xprocessDonation",
    ]);
    expect(batch[0].value).toBe(`0x${ONE.toString(16)}`);
    expect(token.deposit).not.toHaveBeenCalled();
    expect(processDonation).not.toHaveBeenCalled();
  });
});
