/**
 * Run with: deno test supabase/functions/index-onchain-donations
 */
import { Interface } from "https://esm.sh/ethers@6.9.0/abi";
import {
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import { parseGift } from "./events.ts";
import {
  type ChainReader,
  describeError,
  indexContract,
  type IndexedContract,
  type OnchainGift,
  priceAt,
  type PriceFeed,
  priceGifts,
} from "./handler.ts";
import { firstAnswer, indexRpcUrls } from "./networks.ts";

const CONTRACT: IndexedContract = {
  chain_id: 8453,
  address: "0xc0",
  version: "v3",
  is_test: false,
};
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const NOW = 1_800_000_000;

/**
 * Build a gift
 * @param block - Block it is in
 * @param token - Token address
 * @returns Gift
 */
function gift(block: number, token = USDC): OnchainGift {
  return {
    tx_hash: `0x${block}`,
    log_index: 0,
    block_number: block,
    donated_at: new Date(NOW * 1000).toISOString(),
    donation_ref: "0xref",
    cause_id: null,
    donor_address: "0xd0",
    charity_address: "0xc1",
    token_address: token,
    charity_units: "995",
    fee_units: "5",
  };
}

/**
 * Build a feed with one price an hour; the newest is an hour's number of dollars
 * @param rounds - How many rounds it has
 * @param newest - Time of the newest round
 * @returns The feed, and how many rounds were asked for
 */
function hourlyFeed(rounds: number, newest: number) {
  const asked: number[] = [];
  const at = (round: number) => ({
    updatedAt: newest - (rounds - round) * 3600,
    usd: String(round),
  });
  const feed: PriceFeed = {
    latest: () => Promise.resolve({ round: rounds, price: at(rounds) }),
    at: (round) => {
      asked.push(round);
      return Promise.resolve(at(round));
    },
  };
  return { feed, asked };
}

/**
 * Read a contract once
 * @param options - Final block, gifts, largest range the network serves, and
 * the block from which it fails
 * @returns Result, what was saved, and the ranges asked for
 */
async function read(options: {
  final: number;
  start?: number | null;
  gifts?: OnchainGift[];
  serves?: number;
  failsFrom?: number;
  requests?: number;
}) {
  const ranges: Array<[number, number]> = [];
  const reader: ChainReader = {
    finalBlock: () => Promise.resolve(options.final),
    gifts: (from, to) => {
      ranges.push([from, to]);
      if (to - from + 1 > (options.serves ?? Infinity)) {
        return Promise.reject(new Error("range too large"));
      }
      if (to >= (options.failsFrom ?? Infinity)) {
        return Promise.reject(new Error("network down"));
      }
      return Promise.resolve(
        (options.gifts ?? []).filter(
          ({ block_number: block }) => block >= from && block <= to,
        ),
      );
    },
    priceFeed: () => hourlyFeed(1, NOW).feed,
  };
  const { start = 1000 } = options;
  const db = createFakeDatabase({
    rpc: {
      start_onchain_index_run: () => start,
      finish_onchain_index_run: (args) => (args.p_gifts as unknown[]).length,
    },
  });
  const result = await indexContract(
    db.client,
    CONTRACT,
    () => reader,
    () => ranges.length < (options.requests ?? 1000),
  );
  const saved = db.rpcCalls.find((c) => c.name === "finish_onchain_index_run");
  return { result, saved: saved?.args, ranges };
}

Deno.test("reads every block once, and stops short of the newest", async () => {
  const { result, ranges } = await read({ final: 26_063 });
  assertEquals(ranges, [
    [1000, 10_999],
    [11_000, 20_999],
    [21_000, 25_999],
  ]);
  assertEquals(result?.nextBlock, 26_000);
  assertEquals(result?.upToDate, true);
});

Deno.test("asks for fewer blocks when a network refuses", async () => {
  const { result, ranges } = await read({
    final: 2163,
    serves: 100,
    gifts: [gift(1000), gift(1099), gift(1100), gift(2099)],
  });
  assertEquals(result?.recorded, 4);
  assertEquals(result?.nextBlock, 2100);
  const served = ranges.filter(([from, to]) => to - from < 100);
  assertEquals(served.length, 11);
});

Deno.test("keeps what it read before a network failed", async () => {
  const { result, saved } = await read({
    final: 40_000,
    failsFrom: 11_500,
    gifts: [gift(1500), gift(12_000)],
  });
  assertEquals(result?.recorded, 1);
  assertEquals(result?.error, "network down");
  // Everything before the failure is done; the gift after it is read next time.
  assertEquals(Number(saved?.p_next_block) <= 11_500, true);
  assertEquals(Number(saved?.p_next_block) > 11_000, true);
  assertEquals(saved?.p_error, "network down");
});

Deno.test("saves its place when time runs out", async () => {
  const { result } = await read({ final: 90_000, requests: 2 });
  assertEquals(result?.nextBlock, 21_000);
  assertEquals(result?.upToDate, false);
  assertEquals(result?.error, null);
});

Deno.test("moves nothing when there is no new final block", async () => {
  const { result, ranges } = await read({ final: 1010 });
  assertEquals(ranges, []);
  assertEquals(result?.nextBlock, 1000);
});

Deno.test("leaves a contract another run is reading", async () => {
  const { result, ranges } = await read({ final: 5000, start: null });
  assertEquals(result, null);
  assertEquals(ranges, []);
});

Deno.test("names known tokens and records unknown ones", async () => {
  const { saved } = await read({
    final: 5000,
    gifts: [gift(1500), gift(1600, "0xother")],
  });
  const gifts = saved?.p_gifts as Array<Record<string, unknown>>;
  assertEquals(
    gifts.map((g) => [g.token_symbol, g.token_decimals]),
    [
      ["USDC", 6],
      [null, null],
    ],
  );
});

Deno.test("prices a gift at the time it was made", async () => {
  const { feed, asked } = hourlyFeed(5000, NOW);
  assertEquals(await priceAt(feed, NOW + 60), "5000");
  assertEquals(asked, []);
  // 1,000.5 hours ago: the round before that moment, not the nearest
  assertEquals(await priceAt(feed, NOW - 1000.5 * 3600), "3999");
  assertEquals(await priceAt(feed, NOW - 1000 * 3600), "4000");
  assertEquals(asked.length < 50, true);
});

Deno.test("gives no price a feed did not have", async () => {
  // Before the first round
  assertEquals(await priceAt(hourlyFeed(3, NOW).feed, NOW - 9 * 3600), null);
  // Stopped two days before the gift
  assertEquals(await priceAt(hourlyFeed(3, NOW).feed, NOW + 48 * 3600), null);
  const zero: PriceFeed = {
    latest: () =>
      Promise.resolve({ round: 1, price: { updatedAt: NOW, usd: "0.0" } }),
    at: () => Promise.reject(new Error("not asked")),
  };
  assertEquals(await priceAt(zero, NOW), null);
});

Deno.test("prices known tokens on main networks only", async () => {
  const row = (id: string, changes = {}) => ({
    id,
    chain_id: 8453,
    token_address: USDC,
    token_symbol: "USDC",
    donated_at: new Date(NOW * 1000).toISOString(),
    usd_price: null,
    ...changes,
  });
  const db = createFakeDatabase({
    tables: {
      onchain_donations: [
        row("known"),
        row("broken", { chain_id: 1, token_address: USDC }),
        row("unknown", { token_symbol: null, token_address: "0xother" }),
        row("test", { chain_id: 84532 }),
        row("done", { usd_price: "7" }),
      ],
    },
  });
  const reader = {
    priceFeed: () => hourlyFeed(9, NOW).feed,
  } as unknown as ChainReader;
  assertEquals(
    await priceGifts(
      db.client,
      [8453, 1],
      () => reader,
      () => true,
    ),
    1,
  );
  assertEquals(
    db.tables.onchain_donations.map((r) => r.usd_price),
    ["9", null, null, null, "7"],
  );
});

Deno.test("one feed's failure does not stop the next gift", async () => {
  const row = (id: string) => ({
    id,
    chain_id: 8453,
    token_address: USDC,
    token_symbol: "USDC",
    donated_at: new Date(NOW * 1000).toISOString(),
    usd_price: null,
  });
  const db = createFakeDatabase({
    tables: { onchain_donations: [row("first"), row("second")] },
  });
  let calls = 0;
  const connect = () => {
    calls += 1;
    if (calls === 1) throw new Error("network down");
    return {
      priceFeed: () => hourlyFeed(4, NOW).feed,
    } as unknown as ChainReader;
  };
  assertEquals(await priceGifts(db.client, [8453], connect, () => true), 1);
});

const DONOR = "0x7F68F83Ff322000000000000000000000000AbCd";
const FIELDS =
  "address indexed donor, address indexed charity, address token, uint256 charityAmount, uint256 platformTip, uint256 totalTaxDeductible, uint256 timestamp, bytes32 donationId";

Deno.test("reads the events of both contract versions", () => {
  const cause = `0x${"ca".repeat(32)}`;
  const ref = `0x${"ef".repeat(32)}`;
  const native = `0x${"0".repeat(40)}`;
  const values = [
    DONOR.toLowerCase(),
    DONOR.toLowerCase(),
    native,
    995n,
    5n,
    1000n,
    BigInt(NOW),
    ref,
  ];
  for (const [version, extra, args] of [
    ["v1", "", values],
    ["v3", ", bytes32 indexed causeId", [...values, cause]],
  ] as const) {
    const contract = new Interface([
      `event DonationProcessed(${FIELDS}${extra})`,
    ]);
    const log = {
      ...contract.encodeEventLog("DonationProcessed", [...args]),
      transactionHash: "0xtx",
      index: 7,
      blockNumber: 42,
    };
    assertEquals(parseGift(version, log), {
      tx_hash: "0xtx",
      log_index: 7,
      block_number: 42,
      donated_at: new Date(NOW * 1000).toISOString(),
      donation_ref: ref,
      cause_id: version === "v3" ? cause : null,
      donor_address: DONOR.toLowerCase(),
      charity_address: DONOR.toLowerCase(),
      token_address: native,
      charity_units: "995",
      fee_units: "5",
    });
    const other = version === "v1" ? "v3" : "v1";
    assertThrows(() => parseGift(other, log));
  }
});

Deno.test("never stores a network address that may hold a key", () => {
  const error = Object.assign(
    new Error('failed (request={ "url": "https://rpc.example/SECRET" })'),
    { shortMessage: "failed", error: { message: "too busy" } },
  );
  assertEquals(describeError(error), "failed: too busy");
});

Deno.test("prefers a secret network address to the public ones", () => {
  const secrets: Record<string, string> = {
    DESIGNATION_RPC_URL_1: "https://private",
  };
  assertEquals(
    indexRpcUrls(1, (name) => secrets[name]),
    ["https://private"],
  );
  assertEquals(indexRpcUrls(1, () => undefined).length, 2);
  assertThrows(() => indexRpcUrls(5, () => undefined));
});

Deno.test("asks the next address only when one fails", async () => {
  const asked: string[] = [];
  const ask = (source: string) => {
    asked.push(source);
    return source.startsWith("bad")
      ? Promise.reject(new Error(source))
      : Promise.resolve(source);
  };
  assertEquals(await firstAnswer(["bad", "good", "spare"], ask), "good");
  assertEquals(asked, ["bad", "good"]);
  await assertRejects(() => firstAnswer(["bad", "bad too"], ask), Error, "too");
});
