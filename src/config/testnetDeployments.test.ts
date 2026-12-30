import { afterEach, describe, expect, it } from "@jest/globals";
// @ts-expect-error -- resolved by the ".real" mapping in jest.config
import { getChainContractAddresses } from "@/config/env.real";
import { TESTNET_CHAIN_IDS, CHAIN_IDS } from "./contracts";
import { TESTNET_DEPLOYMENTS } from "./testnetDeployments";

const OVERRIDE = "0x9999999999999999999999999999999999999999";
const MAINNETS = [
  CHAIN_IDS.ETHEREUM,
  CHAIN_IDS.BASE,
  CHAIN_IDS.OPTIMISM,
  CHAIN_IDS.ARBITRUM,
  CHAIN_IDS.POLYGON,
  CHAIN_IDS.AVALANCHE,
];

describe("test network deployments", () => {
  afterEach(() => {
    delete process.env.VITE_BASE_SEPOLIA_DONATION_V3_ADDRESS;
  });

  it("covers all six test networks and nothing else", () => {
    expect(Object.keys(TESTNET_DEPLOYMENTS).map(Number).sort()).toEqual(
      [...TESTNET_CHAIN_IDS].sort(),
    );
  });

  it.each(TESTNET_CHAIN_IDS)(
    "gives chain %s its recorded addresses without any setting",
    (chainId) => {
      const addresses = getChainContractAddresses(chainId);
      expect(addresses).toMatchObject(TESTNET_DEPLOYMENTS[chainId]);
      for (const address of [
        addresses.DONATION_V3,
        addresses.TOKEN,
        addresses.TEST_USDC,
      ]) {
        expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
      }
    },
  );

  it("lets a setting replace the recorded address", () => {
    process.env.VITE_BASE_SEPOLIA_DONATION_V3_ADDRESS = OVERRIDE;
    expect(getChainContractAddresses(CHAIN_IDS.BASE_SEPOLIA).DONATION_V3).toBe(
      OVERRIDE,
    );
  });

  it("falls back to the record when the setting is empty", () => {
    process.env.VITE_BASE_SEPOLIA_DONATION_V3_ADDRESS = "";
    expect(getChainContractAddresses(CHAIN_IDS.BASE_SEPOLIA).DONATION_V3).toBe(
      TESTNET_DEPLOYMENTS[CHAIN_IDS.BASE_SEPOLIA].DONATION_V3,
    );
  });

  it.each(MAINNETS)("never opens main network %s by default", (chainId) => {
    expect(getChainContractAddresses(chainId).DONATION_V3).toBeUndefined();
  });
});
