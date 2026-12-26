import { describe, it, expect, jest } from "@jest/globals";

const V3 = "0x2222222222222222222222222222222222222222";
const LEGACY = "0x3333333333333333333333333333333333333333";

/** Configured addresses by chain: Base, Optimism, Arbitrum, Ethereum Sepolia. */
const ADDRESSES: Record<number, Record<string, string>> = {
  8453: { DONATION: LEGACY, DONATION_V3: V3 },
  10: { DONATION: LEGACY },
  42161: { DONATION: LEGACY, DONATION_V3: "not-an-address" },
  11155111: { DONATION_V3: V3 },
};

const actualEnv = await import("@/config/env");
jest.unstable_mockModule("@/config/env", () => ({
  ...actualEnv,
  /** Addresses from the table above. */
  getChainContractAddresses: (chainId: number) => ADDRESSES[chainId] ?? {},
}));
const contracts = await import("./contracts");

describe("getDonationDeployment", () => {
  it("uses DonationV3 once its address is configured", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.BASE)).toEqual({
      version: "v3",
      address: V3,
      chainId: CHAIN_IDS.BASE,
    });
  });

  it("keeps the current contract on chains without a DonationV3 address", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.OPTIMISM)).toEqual({
      version: "legacy",
      address: LEGACY,
      chainId: CHAIN_IDS.OPTIMISM,
    });
  });

  it("ignores a DonationV3 value that is not an address", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.ARBITRUM)?.version).toBe("legacy");
  });

  it("counts a chain with only DonationV3 as deployed", () => {
    const { CHAIN_IDS, getDonationDeployment, hasDeployedContracts } =
      contracts;
    expect(hasDeployedContracts(CHAIN_IDS.ETHEREUM_SEPOLIA)).toBe(true);
    expect(getDonationDeployment(CHAIN_IDS.ETHEREUM_SEPOLIA)?.version).toBe(
      "v3",
    );
  });

  it("returns null for a chain without a donation contract", () => {
    const { getDonationDeployment } = contracts;
    expect(getDonationDeployment(999999 as never)).toBeNull();
  });
});
