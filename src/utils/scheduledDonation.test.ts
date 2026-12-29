import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { ethers } from "ethers";
import { tryGetContractAddress } from "@/config/contracts";
import {
  approveExactAmount,
  getCheckedTokenPrice,
  getReadyDistributionAddress,
  toContractTokenPrice,
} from "./scheduledDonation";

const CHARITY = "0x3333333333333333333333333333333333333333";
const POLYGON = 137;
const POLYGON_DISTRIBUTION = "0x2222222222222222222222222222222222222222";

const paused = jest.fn<() => Promise<boolean>>();
const verifiedCharities = jest.fn<() => Promise<boolean>>();
const getCode = jest.fn<() => Promise<string>>();
const getNetwork = jest.fn<() => Promise<{ chainId: bigint }>>();
const provider = { getCode, getNetwork } as unknown as ethers.Provider;

beforeEach(() => {
  jest.mocked(tryGetContractAddress).mockReset();
  jest.mocked(tryGetContractAddress).mockReturnValue(POLYGON_DISTRIBUTION);
  jest
    .mocked(ethers.Contract)
    .mockImplementation(
      () =>
        ({ paused, verifiedCharities }) as unknown as InstanceType<
          typeof ethers.Contract
        >,
    );
  paused.mockResolvedValue(false);
  verifiedCharities.mockResolvedValue(true);
  getCode.mockResolvedValue("0x6080");
  getNetwork.mockResolvedValue({ chainId: 137n });
});

describe("getReadyDistributionAddress", () => {
  it("uses the contract of the connected chain", async () => {
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).resolves.toBe(POLYGON_DISTRIBUTION);
    expect(tryGetContractAddress).toHaveBeenCalledWith("DISTRIBUTION", POLYGON);
  });

  it("refuses without a chain instead of falling back to Base", async () => {
    await expect(
      getReadyDistributionAddress(provider, null, CHARITY),
    ).rejects.toMatchObject({ problem: "unavailable" });
    expect(tryGetContractAddress).not.toHaveBeenCalled();
  });

  it("refuses when the chain has no configured address", async () => {
    jest.mocked(tryGetContractAddress).mockReturnValue(null as never);
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "unavailable" });
  });

  it("refuses when the address has no code on the chain", async () => {
    getCode.mockResolvedValue("0x");
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "unavailable" });
  });

  it("refuses when the wallet is on another network", async () => {
    getNetwork.mockResolvedValue({ chainId: 8453n });
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "wrong_network" });
  });

  it("refuses when the contract cannot be read", async () => {
    getCode.mockRejectedValue(new Error("RPC down"));
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "unverified" });

    getCode.mockResolvedValue("0x6080");
    paused.mockRejectedValue(new Error("not this contract"));
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "unverified" });
  });

  it("refuses when paused or when the charity is not accepted", async () => {
    paused.mockResolvedValue(true);
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "paused" });

    paused.mockResolvedValue(false);
    verifiedCharities.mockResolvedValue(false);
    await expect(
      getReadyDistributionAddress(provider, POLYGON, CHARITY),
    ).rejects.toMatchObject({ problem: "charity_not_ready" });
  });
});

describe("minimum gift", () => {
  it("sends 18-decimal tokens the plain 8-decimal price", () => {
    expect(toContractTokenPrice(2500, 18)).toBe(250_000_000_000n);
  });

  it("applies the same $10 line to 6-decimal and 18-decimal tokens", () => {
    expect(getCheckedTokenPrice(10_000_000n, 1, 6)).toBe(10n ** 20n);
    expect(getCheckedTokenPrice(10n * 10n ** 18n, 1, 18)).toBe(10n ** 8n);

    expect(() => getCheckedTokenPrice(9_999_999n, 1, 6)).toThrow(
      "below_minimum",
    );
    expect(() => getCheckedTokenPrice(10n ** 19n - 1n, 1, 18)).toThrow(
      "below_minimum",
    );
  });

  it("refuses when there is no usable price", () => {
    for (const price of [undefined, 0, Number.NaN]) {
      expect(() => getCheckedTokenPrice(10n ** 20n, price, 18)).toThrow(
        "price_unavailable",
      );
    }
  });
});

describe("approveExactAmount", () => {
  const wait = jest.fn(() => Promise.resolve({}));
  const allowance = jest.fn<() => Promise<bigint>>();
  const approve = jest.fn(() => Promise.resolve({ wait }));
  const token = { allowance, approve } as unknown as ethers.Contract;

  beforeEach(() => {
    approve.mockClear();
  });

  it("approves only the gift amount", async () => {
    allowance.mockResolvedValue(0n);
    await approveExactAmount(token, "0xOwner", POLYGON_DISTRIBUTION, 500n);
    expect(approve.mock.calls).toEqual([[POLYGON_DISTRIBUTION, 500n]]);
  });

  it("asks for nothing when the allowance is already exact", async () => {
    allowance.mockResolvedValue(500n);
    await approveExactAmount(token, "0xOwner", POLYGON_DISTRIBUTION, 500n);
    expect(approve).not.toHaveBeenCalled();
  });

  it("replaces an old unlimited approval with the exact amount", async () => {
    allowance.mockResolvedValue(2n ** 256n - 1n);
    await approveExactAmount(token, "0xOwner", POLYGON_DISTRIBUTION, 500n);
    expect(approve.mock.calls).toEqual([
      [POLYGON_DISTRIBUTION, 0n],
      [POLYGON_DISTRIBUTION, 500n],
    ]);
  });
});
