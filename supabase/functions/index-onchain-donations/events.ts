/**
 * The gift events of the donation contracts.
 * @module index-onchain-donations/events
 */

import { Interface } from "https://esm.sh/ethers@6.9.0/abi";
import type { OnchainGift } from "./handler.ts";

const EVENT_FIELDS =
  "address indexed donor, address indexed charity, address token, uint256 charityAmount, uint256 platformTip, uint256 totalTaxDeductible, uint256 timestamp, bytes32 donationId";

const EVENT_NAME = "DonationProcessed";

/** The gift event of each contract version; version 3 adds the cause */
const EVENTS = {
  v1: new Interface([`event DonationProcessed(${EVENT_FIELDS})`]),
  v3: new Interface([
    `event DonationProcessed(${EVENT_FIELDS}, bytes32 indexed causeId)`,
  ]),
};

/** Version 3 writes this when a gift names no cause */
const NO_CAUSE = `0x${"0".repeat(64)}`;

/** An event as the network returns it */
interface GiftLog {
  topics: readonly string[];
  data: string;
  transactionHash: string;
  index: number;
  blockNumber: number;
}

/**
 * What to ask a network for
 * @param version - Contract version
 * @returns Filter that matches its gift event
 */
export function giftTopics(version: "v1" | "v3") {
  return EVENTS[version].encodeFilterTopics(EVENT_NAME, []);
}

/**
 * Read one gift event
 * @param version - Contract version that emitted it
 * @param log - Event as the network returned it
 * @returns The gift
 */
export function parseGift(version: "v1" | "v3", log: GiftLog): OnchainGift {
  const event = EVENTS[version].parseLog({
    topics: [...log.topics],
    data: log.data,
  });
  if (!event) throw new Error("Not a gift event");
  const { args } = event;
  const cause = version === "v3" ? String(args.causeId) : NO_CAUSE;
  return {
    tx_hash: log.transactionHash,
    log_index: log.index,
    block_number: log.blockNumber,
    donated_at: new Date(Number(args.timestamp) * 1000).toISOString(),
    donation_ref: args.donationId,
    cause_id: cause === NO_CAUSE ? null : cause,
    donor_address: args.donor.toLowerCase(),
    charity_address: args.charity.toLowerCase(),
    token_address: args.token.toLowerCase(),
    charity_units: args.charityAmount.toString(),
    fee_units: args.platformTip.toString(),
  };
}
