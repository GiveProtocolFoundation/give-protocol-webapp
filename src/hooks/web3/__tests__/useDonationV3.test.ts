import { describe, it, expect, jest, beforeEach } from "@jest/globals";
import { renderHook, act } from "@testing-library/react";
import { Contract, ZeroAddress, ZeroHash } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";

const mockUseContract =
  jest.fn<() => { contract: unknown; deployment: unknown }>();
jest.unstable_mockModule("@/hooks/web3/useContract", () => ({
  useContract: mockUseContract,
}));
const { useDonation, DonationType } =
  await import("@/hooks/web3/useDonation.real");

const DONOR = "0x1111111111111111111111111111111111111111";
const CHARITY = "0x3333333333333333333333333333333333333333";
const USDC = "0x4444444444444444444444444444444444444444";
const V3 = "0x5555555555555555555555555555555555555555";
const CAUSE = `0x${"ab".repeat(32)}`;
const BASE = 8453;

const mockContract = jest.mocked(Contract);
const mockUseWeb3 = jest.mocked(useWeb3);

type Send = (_method: string) => Promise<unknown>;

/**
 * A transaction that confirms.
 * @returns Transaction stub
 */
const confirmed = (): Promise<{ wait: () => Promise<null> }> =>
  Promise.resolve({ wait: () => Promise.resolve(null) });

/** Limits every currency gets in these tests: 1 to 100 units, 6 decimals. */
const CONFIG = {
  enabled: true,
  perTxCap: 100000000n,
  dailyCap: 500000000n,
  dailyWindowStart: 0n,
  dailyVolume: 0n,
  minDonation: 1000000n,
};

/** The native coin takes 0.001 to 0.01. */
const NATIVE_CONFIG = {
  ...CONFIG,
  perTxCap: 10n ** 16n,
  dailyCap: 5n * 10n ** 16n,
  minDonation: 10n ** 15n,
};

/**
 * Stub DonationV3, the token and the wallet.
 * @param options - What to vary from a working setup
 * @returns The stubs to assert on
 */
function setup({
  paused = false,
  version = "v3",
  deploymentChainId = BASE,
  dryRun = () => Promise.resolve(null),
  send = () => Promise.reject(new Error("unsupported")),
}: {
  paused?: boolean;
  version?: string;
  deploymentChainId?: number;
  dryRun?: () => Promise<unknown>;
  send?: Send;
} = {}) {
  const approve = jest.fn(confirmed);
  mockContract.mockImplementation(
    () =>
      ({
        decimals: () => Promise.resolve(6n),
        allowance: () => Promise.resolve(0n),
        approve,
        interface: { encodeFunctionData: (name: string) => `0x${name}` },
      }) as unknown as Contract,
  );
  const processDonation = Object.assign(jest.fn(confirmed), {
    staticCall: jest.fn(dryRun),
  });
  const donateNative = Object.assign(jest.fn(confirmed), {
    staticCall: jest.fn(dryRun),
  });
  const encodeFunctionData = jest.fn((name: string) => `0x${name}`);
  const functions: Record<string, unknown> = {
    paused: () => Promise.resolve(paused),
    tokenConfigs: (token: string) =>
      Promise.resolve(token === ZeroAddress ? NATIVE_CONFIG : CONFIG),
    getCharityInfo: () =>
      Promise.resolve({ isRegistered: true, isActive: true }),
    processDonation,
    donateNative,
  };
  mockUseContract.mockReturnValue({
    contract: {
      getAddress: () => Promise.resolve(V3),
      getFunction: (name: string) => functions[name],
      interface: { encodeFunctionData },
    },
    deployment: { version, address: V3, chainId: deploymentChainId },
  });
  const provider = { send: jest.fn(send) };
  mockUseWeb3.mockReturnValue({
    address: DONOR,
    signer: {},
    chainId: BASE,
    provider,
  } as unknown as ReturnType<typeof useWeb3>);
  return {
    approve,
    processDonation,
    donateNative,
    encodeFunctionData,
    provider,
  };
}

/**
 * Donate through the hook and return the error it throws, if any.
 * @param params - Donation details to change
 * @returns Error message, or null on success
 */
async function donate(
  params: Partial<Parameters<ReturnType<typeof useDonation>["donate"]>[0]> = {},
): Promise<string | null> {
  const { result } = renderHook(() => useDonation());
  let message: string | null = null;
  await act(async () => {
    try {
      await result.current.donate({
        charityAddress: CHARITY,
        amount: "10",
        type: DonationType._TOKEN,
        _tokenAddress: USDC,
        tokenSymbol: "USDC",
        ...params,
      });
    } catch (err) {
      message = (err as Error).message;
    }
  });
  return message;
}

const NATIVE = {
  type: DonationType._NATIVE,
  _tokenAddress: ZeroAddress,
  tokenSymbol: "ETH",
};

beforeEach(() => {
  mockContract.mockReset();
});

describe("useDonation with DonationV3", () => {
  it("sends the native coin in one step, without an approval", async () => {
    const { approve, donateNative } = setup();
    expect(await donate({ ...NATIVE, amount: "0.005" })).toBeNull();
    const args = [CHARITY, 0n, ZeroHash, { value: 5n * 10n ** 15n }];
    expect(donateNative.staticCall).toHaveBeenCalledWith(...args);
    expect(donateNative).toHaveBeenCalledWith(...args);
    expect(approve).not.toHaveBeenCalled();
  });

  it("approves the exact amount for DonationV3, then donates", async () => {
    const { approve, processDonation } = setup();
    expect(await donate({ causeId: CAUSE })).toBeNull();
    expect(approve).toHaveBeenCalledWith(V3, 10000000n);
    expect(processDonation).toHaveBeenCalledWith(
      CHARITY,
      USDC,
      10000000n,
      0n,
      CAUSE,
      {},
    );
  });

  it("puts the V3 call in the batch when the wallet supports it", async () => {
    const { processDonation, encodeFunctionData, provider } = setup({
      send: (method) => {
        if (method === "wallet_getCapabilities") {
          return Promise.resolve({ "0x2105": { atomicBatch: true } });
        }
        return Promise.resolve(
          method === "wallet_sendCalls" ? "bundle" : { status: "CONFIRMED" },
        );
      },
    });
    expect(await donate()).toBeNull();
    expect(encodeFunctionData).toHaveBeenCalledWith("processDonation", [
      CHARITY,
      USDC,
      10000000n,
      0n,
      ZeroHash,
    ]);
    expect(provider.send).toHaveBeenCalledWith(
      "wallet_sendCalls",
      expect.anything(),
    );
    expect(processDonation).not.toHaveBeenCalled();
  });

  it("refuses an amount over a limit before asking for an approval", async () => {
    const { approve, processDonation } = setup();
    expect(await donate({ amount: "101" })).toContain("maximum");
    expect(await donate({ amount: "0.5" })).toContain("minimum");
    expect(await donate({ ...NATIVE, amount: "0.02" })).toContain("0.01 ETH");
    expect(approve).not.toHaveBeenCalled();
    expect(processDonation).not.toHaveBeenCalled();
  });

  it("refuses an amount the token cannot represent", async () => {
    const { approve } = setup({ version: "legacy" });
    expect(await donate({ amount: "0.0000001" })).toContain("too small");
    expect(approve).not.toHaveBeenCalled();
  });

  it("stops while the contract is paused", async () => {
    const { approve } = setup({ paused: true });
    expect(await donate()).toContain("paused");
    expect(approve).not.toHaveBeenCalled();
  });

  it("shows the contract's own refusal instead of sending", async () => {
    const { processDonation } = setup({
      dryRun: () =>
        Promise.reject(
          Object.assign(new Error("reverted"), {
            revert: { name: "TokenNotAllowed", args: [USDC] },
          }),
        ),
    });
    expect(await donate()).toContain("USDC donations aren't accepted");
    expect(processDonation).not.toHaveBeenCalled();
  });

  it("still sends when the dry run fails for another reason", async () => {
    const { processDonation } = setup({
      dryRun: () => Promise.reject(new Error("rpc lag")),
    });
    expect(await donate()).toBeNull();
    expect(processDonation).toHaveBeenCalled();
  });

  it("never donates through the previous network's contract", async () => {
    const { approve } = setup({ deploymentChainId: 1 });
    expect(await donate()).toContain("changed network");
    expect(approve).not.toHaveBeenCalled();
  });

  it("does not send the native coin to the current contract", async () => {
    const { donateNative } = setup({ version: "legacy" });
    expect(await donate({ ...NATIVE, amount: "0.005" })).toContain(
      "not yet supported",
    );
    expect(donateNative).not.toHaveBeenCalled();
  });
});
