import { CHAINLINK_FEEDS } from "@/config/chainlink.real";
import type { ChainId } from "@/config/contracts";
import { CHAIN_TOKENS } from "@/config/tokens";
import {
  findOnchainToken,
  NATIVE_TOKEN,
  ONCHAIN_TOKENS,
} from "../../../supabase/functions/_shared/onchain-tokens.ts";

const chainIds = Object.keys(CHAIN_TOKENS).map(Number) as ChainId[];

describe("tokens of recorded crypto gifts", () => {
  it.each(chainIds)("match the tokens donors can choose on %s", (chainId) => {
    const offered = (CHAIN_TOKENS[chainId] ?? []).map((token) => [
      token.address.toLowerCase(),
      token.symbol,
      token.decimals,
    ]);
    const recorded = Object.entries(ONCHAIN_TOKENS[chainId] ?? {}).map(
      ([address, token]) => [
        address.toLowerCase(),
        token.symbol,
        token.decimals,
      ],
    );
    expect(offered.length).toBeGreaterThan(0);
    expect(recorded).toEqual(expect.arrayContaining(offered));
  });

  it.each([1, 10, 137, 8453, 42161, 43114] as ChainId[])(
    "are priced by the feeds the app shows prices from on %s",
    (chainId) => {
      const priced = Object.values(ONCHAIN_TOKENS[chainId]);
      // The app has no feed for bridged USDC; its gifts use the one for USDC.
      const shown = priced.map(({ symbol }) => [
        symbol,
        CHAINLINK_FEEDS[chainId]?.[symbol === "USDC.e" ? "USDC" : symbol]
          ?.address,
      ]);
      expect(priced.map(({ symbol, feed }) => [symbol, feed])).toEqual(shown);
    },
  );

  it.each([84532, 11155420, 421614, 80002, 43113, 11155111])(
    "have no price on test network %s",
    (chainId) => {
      const feeds = Object.values(ONCHAIN_TOKENS[chainId]).map((t) => t.feed);
      expect(feeds).toEqual(feeds.map(() => null));
    },
  );

  it("are found whatever the case of the address", () => {
    const usdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
    expect(findOnchainToken(8453, usdc.toLowerCase())?.symbol).toBe("USDC");
    expect(findOnchainToken(137, NATIVE_TOKEN)?.symbol).toBe("POL");
    expect(findOnchainToken(8453, "0xother")).toBeUndefined();
    expect(findOnchainToken(5, NATIVE_TOKEN)).toBeUndefined();
  });
});
