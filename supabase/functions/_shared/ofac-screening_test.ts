import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { screenSubjectAgainstDb } from "./ofac-screening.ts";

const SNAPSHOT = "2026-12-26T10:15:06.642+00:00";
const WALLET = "0xABCDEF0000000000000000000000000000000001";

const ENTRY = {
  entity_number: "306",
  name: "BANCO NACIONAL DE CUBA",
  entry_type: "-0-",
  programs: ["CUBA"],
  remark: "",
  alt_names: ["BNC"],
  digital_currency_addresses: [
    { currency: "ETH", address: WALLET, key: WALLET.toLowerCase() },
  ],
};

/**
 * Stand-in for the database client that answers the candidate lookup
 * @param answer - Data or error the lookup returns
 * @returns The client and the calls it received
 */
function fakeClient(answer: { data: unknown; error: unknown }) {
  const calls: unknown[][] = [];
  const client = {
    /**
     * Records the call
     * @param args - Function name and arguments
     * @returns The prepared answer
     */
    rpc: (...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(answer);
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

/**
 * Lookup answer for a list with the given candidates
 * @param entries - Candidate rows
 * @param listSize - Rows in the whole list
 * @returns The answer
 */
function found(entries: unknown[], listSize = 19635) {
  return {
    data: { list_size: listSize, snapshot_at: SNAPSHOT, entries },
    error: null,
  };
}

Deno.test("asks for the words of each name and the wallet keys", async () => {
  const { client, calls } = fakeClient(found([]));
  await screenSubjectAgainstDb(client, {
    orgName: "The Banco Nacional, Inc.",
    officers: ["José María", "--"],
    wallets: [WALLET],
  });
  assertEquals(calls, [
    [
      "find_ofac_candidates",
      {
        p_names: [
          ["banco", "nacional"],
          ["jose", "maria"],
        ],
        p_address_keys: [WALLET.toLowerCase()],
      },
    ],
  ]);
});

Deno.test("passes when the list has no candidates", async () => {
  const outcome = await screenSubjectAgainstDb(fakeClient(found([])).client, {
    orgName: "Kind Neighbours",
    officers: [],
    wallets: [],
  });
  assertEquals(outcome.status, "passed");
  assertEquals(outcome.snapshotAt, SNAPSHOT);
});

Deno.test("passes a candidate that only shares words", async () => {
  const { client } = fakeClient(found([ENTRY]));
  const outcome = await screenSubjectAgainstDb(client, {
    orgName: "Banco Nacional",
    officers: [],
    wallets: [],
  });
  assertEquals(outcome.status, "passed");
});

Deno.test("flags a matching name and a matching wallet", async () => {
  const { client } = fakeClient(found([ENTRY]));
  const outcome = await screenSubjectAgainstDb(client, {
    orgName: "Banco de Cuba Nacional",
    officers: [],
    wallets: [WALLET],
  });
  assertEquals(outcome.status, "flagged");
  assertEquals(outcome.result?.orgName.matchedEntityNumber, "306");
  assertEquals(outcome.result?.wallets[0].matched, true);
});

Deno.test(
  "is unavailable, not passed, when the list can't be used",
  async () => {
    const answers = [
      found([], 0),
      { data: null, error: null },
      { data: null, error: { message: "boom" } },
    ];
    for (const answer of answers) {
      const outcome = await screenSubjectAgainstDb(fakeClient(answer).client, {
        orgName: "Kind Neighbours",
        officers: [],
        wallets: [],
      });
      assertEquals(outcome.status, "unavailable");
    }
  },
);
