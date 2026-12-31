/**
 * Reads donation events and price feeds from one network.
 * @module index-onchain-donations/chain
 */

import { ethers } from "https://esm.sh/ethers@6.9.0";
import { giftTopics, parseGift } from "./events.ts";
import type { ChainReader, PriceRound } from "./handler.ts";
import { firstAnswer } from "./networks.ts";

const FEED_ABI = [
  "function decimals() view returns (uint8)",
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
];

/** A feed's round number carries a phase in its upper bits */
const PHASE_BITS = 64n;

/** How long one request to the network may take */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * Open a network
 * @param rpcUrls - Network addresses, best first
 * @param chainId - Chain ID it must serve
 * @param contract - Donation contract, when gifts are to be read
 * @returns Reader for the network
 */
export function openChain(
  rpcUrls: readonly string[],
  chainId: number,
  contract?: { address: string; version: "v1" | "v3" },
): ChainReader {
  const providers = rpcUrls.map((rpcUrl) => {
    const request = new ethers.FetchRequest(rpcUrl);
    request.timeout = REQUEST_TIMEOUT_MS;
    // Give up soon on a busy network; the next run goes on from the same block.
    request.setThrottleParams({ maxAttempts: 4, slotInterval: 250 });
    return new ethers.JsonRpcProvider(request, chainId, {
      staticNetwork: true,
      batchMaxCount: 1,
    });
  });

  return {
    finalBlock() {
      return firstAnswer(providers, async (provider) => {
        const block = await provider.getBlock("finalized");
        if (!block) throw new Error("The network gave no final block");
        return block.number;
      });
    },
    async gifts(from, to) {
      if (!contract) return [];
      const { version, address } = contract;
      const logs = await firstAnswer(providers, (provider) =>
        provider.getLogs({
          address,
          topics: giftTopics(version),
          fromBlock: from,
          toBlock: to,
        }),
      );
      return logs.map((log) => parseGift(version, log));
    },
    priceFeed(address) {
      const feeds = providers.map(
        (provider) => new ethers.Contract(address, FEED_ABI, provider),
      );
      let phase = 0n;
      let decimals: Promise<bigint> | undefined;
      const toRound = async (data: ethers.Result): Promise<PriceRound> => {
        decimals ??= firstAnswer(feeds, (feed) => feed.decimals());
        return {
          updatedAt: Number(data.updatedAt),
          usd: ethers.formatUnits(data.answer, await decimals),
        };
      };
      return {
        async latest() {
          const data = await firstAnswer(feeds, (feed) =>
            feed.latestRoundData(),
          );
          phase = data.roundId >> PHASE_BITS;
          return {
            round: Number(data.roundId - (phase << PHASE_BITS)),
            price: await toRound(data),
          };
        },
        async at(round) {
          return toRound(
            await firstAnswer(feeds, (feed) =>
              feed.getRoundData((phase << PHASE_BITS) + BigInt(round)),
            ),
          );
        },
      };
    },
  };
}
