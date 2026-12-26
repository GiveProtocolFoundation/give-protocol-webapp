import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isSafeToPrune, pruneStaleEntries } from "./prune.ts";

const SNAPSHOT = "2026-12-26T10:15:06.642Z";
const STALE = `snapshot_at.is.null,snapshot_at.lt."${SNAPSHOT}"`;

interface Reply {
  count: number | null;
  error: { message: string } | null;
}

/**
 * Stand-in for the database client that records the calls it gets
 * @param countReply - Answer to the count
 * @param deleteReply - Answer to the delete
 * @returns The client and the recorded calls
 */
function fakeClient(countReply: Reply, deleteReply: Reply) {
  const calls: string[] = [];
  /**
   * Builds the filter step of one query
   * @param name - Query name to record
   * @param reply - Answer to give
   * @returns Object with the filter method
   */
  const step = (name: string, reply: Reply) => ({
    /**
     * Records the filter and answers
     * @param filter - PostgREST filter
     * @returns The prepared answer
     */
    or: (filter: string) => {
      calls.push(`${name} ${filter}`);
      return Promise.resolve(reply);
    },
  });
  const client = {
    /**
     * Starts a query
     * @param table - Table name
     * @returns The query steps
     */
    from: (table: string) => ({
      /**
       * Counts rows
       * @returns The filter step
       */
      select: () => step(`count ${table}`, countReply),
      /**
       * Deletes rows
       * @returns The filter step
       */
      delete: () => step(`delete ${table}`, deleteReply),
    }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

Deno.test("removes the entries this run did not write", async () => {
  const { client, calls } = fakeClient(
    { count: 130, error: null },
    { count: 130, error: null },
  );
  assertEquals(await pruneStaleEntries(client, SNAPSHOT, 19635), {
    pruned: 130,
  });
  assertEquals(calls, [
    `count ofac_sdn_entries ${STALE}`,
    `delete ofac_sdn_entries ${STALE}`,
  ]);
});

Deno.test("deletes nothing when every entry is current", async () => {
  const { client, calls } = fakeClient(
    { count: 0, error: null },
    { count: 0, error: null },
  );
  assertEquals(await pruneStaleEntries(client, SNAPSHOT, 19635), { pruned: 0 });
  assertEquals(calls.length, 1);
});

Deno.test("keeps everything when the download looks incomplete", async () => {
  const { client, calls } = fakeClient(
    { count: 9000, error: null },
    { count: 9000, error: null },
  );
  const result = await pruneStaleEntries(client, SNAPSHOT, 10635);
  assertEquals(result.pruned, 0);
  assert(result.error?.includes("incomplete"));
  assertEquals(calls.length, 1);
});

Deno.test("reports a failed count and a failed delete", async () => {
  const failed: Reply = { count: null, error: { message: "boom" } };
  const badCount = fakeClient(failed, failed);
  assertEquals(await pruneStaleEntries(badCount.client, SNAPSHOT, 100), {
    pruned: 0,
    error: "boom",
  });
  assertEquals(badCount.calls.length, 1);

  const badDelete = fakeClient({ count: 1, error: null }, failed);
  assertEquals(await pruneStaleEntries(badDelete.client, SNAPSHOT, 100), {
    pruned: 0,
    error: "boom",
  });
});

Deno.test("the limit is five percent of the list", () => {
  assert(isSafeToPrune(5, 100));
  assert(!isSafeToPrune(6, 100));
});
