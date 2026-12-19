import { describe, it, expect } from "@jest/globals";
import { tryGetContractAddress, CHAIN_IDS } from "./contracts";

describe("tryGetContractAddress", () => {
  it("returns undefined instead of throwing for an unknown chain", () => {
    expect(tryGetContractAddress("DONATION", 999999 as never)).toBeUndefined();
  });

  it("returns an address string for a configured testnet chain", () => {
    expect(
      typeof tryGetContractAddress("DONATION", CHAIN_IDS.BASE_SEPOLIA),
    ).toBe("string");
  });
});
