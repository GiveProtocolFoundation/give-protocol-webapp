import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isSafeToPrune, pruneStaleEntries } from "./prune.ts";

const SNAPSHOT = "2026-12-26T10:15:06.642Z";
const STALE = `snapshot_at.is.null,snapshot_at.lt."${SNAPSHOT}"`;

/**
 * Makes a list of entity numbers
 * @param prefix - Text before each number
 * @param count - How many to make
 * @returns The entity numbers
 */
function numbers(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_unused, index) => `${prefix}${index}`);
}

/**
 * Stand-in for the database client that records the deletes it gets
 * @param stale - Entity numbers saved with an older time
 * @param failOn - Request that fails
 * @returns The client, the deleted batches and the filters used
 */
function fakeClient(stale: string[], failOn?: "select" | "delete") {
  const batches: string[][] = [];
  const filters: string[] = [];
  const error = { message: "boom" };

  /**
   * Answers a read of the outdated entries, page by page
   * @returns The query steps
   */
  const select = () => {
    const query = {
      /**
       * Records the filter
       * @param filter - PostgREST filter
       * @returns The query
       */
      or: (filter: string) => {
        filters.push(filter);
        return query;
      },
      /**
       * Accepts the sort order
       * @returns The query
       */
      order: () => query,
      /**
       * Answers with one page
       * @param from - First row
       * @param to - Last row
       * @returns The page, or the error
       */
      range: (from: number, to: number) =>
        Promise.resolve(
          failOn === "select"
            ? { data: null, error }
            : {
                data: stale
                  .slice(from, to + 1)
                  .map((entityNumber) => ({ entity_number: entityNumber })),
                error: null,
              },
        ),
    };
    return query;
  };

  /**
   * Answers a delete
   * @returns The query steps
   */
  const remove = () => ({
    /**
     * Takes the entries to delete
     * @param _column - Column name
     * @param batch - Entity numbers
     * @returns The last query step
     */
    in: (_column: string, batch: string[]) => ({
      /**
       * Records the delete and answers
       * @param filter - PostgREST filter
       * @returns The count, or the error
       */
      or: (filter: string) => {
        filters.push(filter);
        if (failOn === "delete") {
          return Promise.resolve({ count: null, error });
        }
        batches.push(batch);
        return Promise.resolve({ count: batch.length, error: null });
      },
    }),
  });

  /**
   * Starts a query
   * @returns The query steps
   */
  const from = () => ({ select, delete: remove });
  return { client: { from } as unknown as SupabaseClient, batches, filters };
}

Deno.test(
  "removes the entries that left the list, in small batches",
  async () => {
    const gone = numbers("gone-", 130);
    const { client, batches, filters } = fakeClient(gone);
    assertEquals(
      await pruneStaleEntries(client, SNAPSHOT, numbers("listed-", 19635)),
      { pruned: 130 },
    );
    assertEquals(
      batches.map((batch) => batch.length),
      [100, 30],
    );
    assertEquals(batches.flat(), gone);
    assert(filters.every((filter) => filter === STALE));
  },
);

Deno.test(
  "keeps listed entries that a run at the same moment gave an older time",
  async () => {
    const listed = numbers("listed-", 2500);
    const { client, batches } = fakeClient([...listed, "gone-0"]);
    assertEquals(await pruneStaleEntries(client, SNAPSHOT, listed), {
      pruned: 1,
    });
    assertEquals(batches, [["gone-0"]]);
  },
);

Deno.test("deletes nothing when every entry is current", async () => {
  const { client, batches } = fakeClient([]);
  assertEquals(await pruneStaleEntries(client, SNAPSHOT, numbers("a", 10)), {
    pruned: 0,
  });
  assertEquals(batches, []);
});

Deno.test("keeps everything when the download looks incomplete", async () => {
  const { client, batches } = fakeClient(numbers("missing-", 9000));
  const result = await pruneStaleEntries(
    client,
    SNAPSHOT,
    numbers("listed-", 10635),
  );
  assertEquals(result.pruned, 0);
  assert(result.error?.includes("incomplete"));
  assertEquals(batches, []);
});

Deno.test("reports a failed read and a failed delete", async () => {
  for (const failOn of ["select", "delete"] as const) {
    const { client } = fakeClient(["gone-0"], failOn);
    assertEquals(await pruneStaleEntries(client, SNAPSHOT, numbers("a", 100)), {
      pruned: 0,
      error: "boom",
    });
  }
});

Deno.test("the limit is five percent of the list", () => {
  assert(isSafeToPrune(5, 100));
  assert(!isSafeToPrune(6, 100));
});
