import { describe, it, expect, jest } from "@jest/globals";

const V3 = "0x2222222222222222222222222222222222222222";
const LEGACY = "0x3333333333333333333333333333333333333333";

/** Configured addresses: four main networks, then Ethereum and Base Sepolia. */
const ADDRESSES: Record<number, Record<string, string>> = {
  8453: { DONATION: LEGACY, DONATION_V3: V3 },
  10: { DONATION: LEGACY },
  42161: { DONATION: LEGACY, DONATION_V3: "not-an-address" },
  11155111: { DONATION_V3: V3 },
  84532: { DONATION: LEGACY },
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

  it("never uses the first version on a main network", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.OPTIMISM)).toBeNull();
  });

  it("ignores a DonationV3 value that is not an address", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.ARBITRUM)).toBeNull();
  });

  it("still uses the first version on a testnet without DonationV3", () => {
    const { CHAIN_IDS, getDonationDeployment } = contracts;
    expect(getDonationDeployment(CHAIN_IDS.BASE_SEPOLIA)).toEqual({
      version: "legacy",
      address: LEGACY,
      chainId: CHAIN_IDS.BASE_SEPOLIA,
    });
  });

  it("keeps networks selectable, so charities can connect before gifts open", () => {
    const { CHAIN_IDS, getAvailableChains } = contracts;
    expect(getAvailableChains(false).map(({ id }) => id)).toContain(
      CHAIN_IDS.OPTIMISM,
    );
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

describe("isCryptoGivingOpen", () => {
  it("is open when a network has DonationV3", () => {
    expect(contracts.isCryptoGivingOpen(false)).toBe(true);
  });

  it("is closed on main networks that have only the first version", () => {
    const { CHAIN_IDS, CONTRACT_ADDRESSES, isCryptoGivingOpen } = contracts;
    const base = CONTRACT_ADDRESSES[CHAIN_IDS.BASE];
    CONTRACT_ADDRESSES[CHAIN_IDS.BASE] = { ...base, DONATION_V3: undefined };
    try {
      expect(isCryptoGivingOpen(false)).toBe(false);
      expect(isCryptoGivingOpen(true)).toBe(true);
    } finally {
      CONTRACT_ADDRESSES[CHAIN_IDS.BASE] = base;
    }
  });
});
