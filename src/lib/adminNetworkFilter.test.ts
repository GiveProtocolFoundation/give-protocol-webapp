import { describe, it, expect } from "@jest/globals";
import { filterChainsByAdminList } from "./adminNetworkFilter";
import type { ChainConfig } from "@/config/contracts";

const base = { id: 8453, isTestnet: false } as unknown as ChainConfig;
const eth = { id: 1, isTestnet: false } as unknown as ChainConfig;
const baseSepolia = { id: 84532, isTestnet: true } as unknown as ChainConfig;
const chains = [eth, base, baseSepolia];

describe("filterChainsByAdminList", () => {
  it("returns every chain while the admin list is loading or empty", () => {
    expect(filterChainsByAdminList(chains, null, false)).toEqual(chains);
    expect(filterChainsByAdminList(chains, [], false)).toEqual(chains);
  });

  it("keeps only admin-enabled chains by default", () => {
    expect(filterChainsByAdminList(chains, [8453], false)).toEqual([base]);
  });

  it("drops testnets the admin list does not name", () => {
    expect(filterChainsByAdminList(chains, [1, 8453], false)).toEqual([
      eth,
      base,
    ]);
  });

  it("keeps testnets for the Android test build", () => {
    expect(filterChainsByAdminList(chains, [1, 8453], true)).toEqual(chains);
  });
});
