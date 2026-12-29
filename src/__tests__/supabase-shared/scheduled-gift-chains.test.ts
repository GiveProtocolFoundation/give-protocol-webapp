import { CHAIN_TOKENS } from "@/config/tokens";
import type { ChainId } from "@/config/contracts";
import { SCHEDULED_GIFT_CHAINS } from "../../../supabase/functions/_shared/scheduled-gift-chains.ts";

describe("scheduled gift chains", () => {
  it.each(SCHEDULED_GIFT_CHAINS.map((chain) => [chain.name, chain] as const))(
    "pays out every token donors can choose on %s",
    (_name, chain) => {
      const offered = (CHAIN_TOKENS[chain.chainId as ChainId] ?? [])
        .filter((token) => !token.isNative)
        .map((token) => token.address.toLowerCase());

      expect(offered.length).toBeGreaterThan(0);
      expect(chain.tokens.map((token) => token.toLowerCase()).sort()).toEqual(
        offered.sort(),
      );
    },
  );
});
