/**
 * Copies the gifts a donation contract recorded on its network into the
 * database, and gives each its dollar value.
 * @module index-onchain-donations/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { findOnchainToken } from "../_shared/onchain-tokens.ts";

/** A contract to read, as stored in onchain_contracts */
export interface IndexedContract {
  chain_id: number;
  address: string;
  version: "v1" | "v3";
  is_test: boolean;
}

/** A gift as its contract recorded it. Addresses are lowercase. */
export interface OnchainGift {
  tx_hash: string;
  log_index: number;
  block_number: number;
  donated_at: string;
  donation_ref: string;
  cause_id: string | null;
  donor_address: string;
  charity_address: string;
  token_address: string;
  charity_units: string;
  fee_units: string;
}

/** One value of a price feed */
export interface PriceRound {
  /** Seconds since 1970 */
  updatedAt: number;
  /** US dollars, as a decimal string */
  usd: string;
}

export interface PriceFeed {
  /** The newest round's number; rounds count up from 1 */
  latest(): Promise<{ round: number; price: PriceRound }>;
  /** An earlier round */
  at(round: number): Promise<PriceRound>;
}

/** What this function needs from one network */
export interface ChainReader {
  /** Newest block that can no longer be undone */
  finalBlock(): Promise<number>;
  gifts(from: number, to: number): Promise<OnchainGift[]>;
  priceFeed(address: string): PriceFeed;
}

/**
 * Blocks left unread behind the final one. A public address is served by many
 * machines, and one that lags answers "no gifts" for blocks it does not have.
 */
const BLOCK_MARGIN = 64;

/** Networks differ in how many blocks they serve at once */
const LARGEST_RANGE = 10_000;
const SMALLEST_RANGE = 100;

/** A feed that has not moved for this long is not trusted */
const MAX_PRICE_AGE_SECONDS = 26 * 3600;

/** Gifts to price in one run */
const PRICE_BATCH = 50;

export interface IndexResult {
  recorded: number;
  nextBlock: number;
  /** True once everything final has been read */
  upToDate: boolean;
  error: string | null;
}

/**
 * Say what went wrong. The network library's full message can hold the network
 * address, which may carry an access key, so only its short form is used.
 * @param error - What was thrown
 * @returns Message safe to store and show
 */
export function describeError(error: unknown): string {
  const {
    shortMessage,
    message,
    error: cause,
  } = error as {
    shortMessage?: string;
    message?: string;
    error?: { message?: string } | null;
  };
  return [shortMessage ?? message, cause?.message]
    .filter(Boolean)
    .join(": ")
    .slice(0, 300);
}

/**
 * Read gifts from a block on, in ranges as large as the network allows
 * @param reader - Network access
 * @param from - First block to read
 * @param hasTime - Whether another request may start
 * @returns The gifts, and how far the reading got
 */
async function readGifts(
  reader: ChainReader,
  from: number,
  hasTime: () => boolean,
): Promise<{
  gifts: OnchainGift[];
  next: number;
  upToDate: boolean;
  error: string | null;
}> {
  const gifts: OnchainGift[] = [];
  let next = from;
  try {
    const last = (await reader.finalBlock()) - BLOCK_MARGIN;
    let range = LARGEST_RANGE;
    while (next <= last && hasTime()) {
      const to = Math.min(next + range - 1, last);
      try {
        gifts.push(...(await reader.gifts(next, to)));
        next = to + 1;
      } catch (error) {
        if (range <= SMALLEST_RANGE) throw error;
        range = Math.max(SMALLEST_RANGE, Math.floor(range / 4));
      }
    }
    return { gifts, next, upToDate: next > last, error: null };
  } catch (error) {
    // What was read before the failure still counts.
    return { gifts, next, upToDate: false, error: describeError(error) };
  }
}

/**
 * Read one contract from where the last run stopped
 * @param db - Database access
 * @param contract - Contract to read
 * @param connect - Opens the network
 * @param hasTime - Whether another request may start
 * @returns What happened, or null when another run holds the contract
 */
export async function indexContract(
  db: SupabaseClient,
  contract: IndexedContract,
  connect: () => ChainReader,
  hasTime: () => boolean,
): Promise<IndexResult | null> {
  const key = { p_chain_id: contract.chain_id, p_address: contract.address };
  const started = await db.rpc("start_onchain_index_run", key);
  if (started.error) throw new Error(started.error.message);
  if (started.data === null) return null;

  const read = await readGifts(connect(), Number(started.data), hasTime);
  const finished = await db.rpc("finish_onchain_index_run", {
    ...key,
    p_next_block: read.next,
    p_gifts: read.gifts.map((gift) => {
      const token = findOnchainToken(contract.chain_id, gift.token_address);
      return {
        ...gift,
        token_symbol: token?.symbol ?? null,
        token_decimals: token?.decimals ?? null,
      };
    }),
    p_error: read.error,
  });
  if (finished.error) throw new Error(finished.error.message);
  return {
    recorded: Number(finished.data),
    nextBlock: read.next,
    upToDate: read.upToDate,
    error: read.error,
  };
}

/**
 * The price a feed showed at a moment. Feeds keep their earlier rounds, so a
 * gift found late is still valued at the time it was made.
 * @param feed - Price feed
 * @param time - Seconds since 1970
 * @returns US dollars per token, or null when the feed had no fresh price then
 */
export async function priceAt(
  feed: PriceFeed,
  time: number,
): Promise<string | null> {
  const latest = await feed.latest();
  let found = latest.price;
  if (found.updatedAt > time) {
    // Step back in growing strides to a round before that moment...
    let after = latest.round;
    let before = after;
    for (let stride = 1; found.updatedAt > time; stride *= 2) {
      if (before === 1) return null;
      after = before;
      before = Math.max(1, before - stride);
      found = await feed.at(before);
    }
    // ...then close in on the last such round.
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      const price = await feed.at(middle);
      if (price.updatedAt > time) {
        after = middle;
      } else {
        before = middle;
        found = price;
      }
    }
  }
  const isFresh = time - found.updatedAt <= MAX_PRICE_AGE_SECONDS;
  return isFresh && Number(found.usd) > 0 ? found.usd : null;
}

/**
 * Give gifts on main networks their dollar value
 * @param db - Database access
 * @param chainIds - Main networks being read
 * @param connect - Opens a network
 * @param hasTime - Whether another gift may start
 * @returns How many gifts were priced
 */
export async function priceGifts(
  db: SupabaseClient,
  chainIds: readonly number[],
  connect: (chainId: number) => ChainReader,
  hasTime: () => boolean,
): Promise<number> {
  const { data, error } = await db
    .from("onchain_donations")
    .select("id, chain_id, token_address, donated_at")
    .is("usd_price", null)
    .not("token_symbol", "is", null)
    .in("chain_id", [...chainIds])
    .order("recorded_at", { ascending: false })
    .limit(PRICE_BATCH);
  if (error) throw new Error(error.message);

  let priced = 0;
  for (const gift of data ?? []) {
    if (!hasTime()) break;
    const feed = findOnchainToken(gift.chain_id, gift.token_address)?.feed;
    if (!feed) continue;
    try {
      const usd = await priceAt(
        connect(gift.chain_id).priceFeed(feed),
        Math.floor(Date.parse(gift.donated_at) / 1000),
      );
      if (usd === null) continue;
      const saved = await db
        .from("onchain_donations")
        .update({ usd_price: usd })
        .eq("id", gift.id);
      if (saved.error) throw new Error(saved.error.message);
      priced += 1;
    } catch (cause) {
      // The next run tries again, and an alert shows a gift that stays unpriced.
      console.error(`No price for ${gift.id}:`, describeError(cause));
    }
  }
  return priced;
}
