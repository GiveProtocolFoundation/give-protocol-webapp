import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase } from "../_shared/testing/fake-supabase.ts";
import { cancelRequest } from "./cancel.ts";

const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();
const TOMORROW = new Date(Date.now() + 86_400_000).toISOString();

for (const [name, user, status, date, expected, statusAfter] of [
  ["cancels a waiting request", "ada", "pending", TOMORROW, null, "cancelled"],
  [
    "refuses once the wait is over",
    "ada",
    "pending",
    YESTERDAY,
    409,
    "pending",
  ],
  ["refuses once it started", "ada", "processing", TOMORROW, 409, "processing"],
  ["hides other people's requests", "bob", "pending", TOMORROW, 404, "pending"],
] as Array<[string, string, string, string, number | null, string]>) {
  Deno.test(name, async () => {
    const { client, tables } = createFakeDatabase({
      tables: {
        erasure_requests: [
          { id: "r1", user_id: "ada", status, scheduled_deletion_date: date },
        ],
      },
    });
    const refusal = await cancelRequest(client, user, "r1");
    assertEquals(refusal?.status ?? null, expected);
    assertEquals(tables.erasure_requests[0].status, statusAfter);
  });
}
