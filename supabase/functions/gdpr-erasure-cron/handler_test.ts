import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  createFakeDatabase,
  type Row,
} from "../_shared/testing/fake-supabase.ts";
import { runErasure } from "./handler.ts";

const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();
const TOMORROW = new Date(Date.now() + 86_400_000).toISOString();

/**
 * Build a deletion request
 * @param id - Request id; the user is named after it
 * @param changes - Columns that differ from a request that is due
 * @returns Row of erasure_requests
 */
function makeRequest(id: string, changes: Row = {}): Row {
  return {
    id,
    user_id: `user-of-${id}`,
    status: "pending",
    scheduled_deletion_date: YESTERDAY,
    ...changes,
  };
}

interface SetupOptions {
  requests: Row[];
  exports?: Row[];
  receiptInbox?: Row[];
  /** Message to fail erase_account with, by request id */
  accountErrors?: Record<string, string>;
  givingFails?: boolean;
  storageFails?: boolean;
  inboxStorageFails?: boolean;
}

/**
 * Create a database whose functions fail on demand
 * @param options - Requests, exports and failures
 * @returns The fake database and the export files deleted
 */
function setUp(options: SetupOptions) {
  const removed: string[] = [];
  const database = createFakeDatabase({
    tables: {
      erasure_requests: options.requests,
      export_requests: options.exports ?? [],
      receipt_inbox: options.receiptInbox ?? [],
    },
    rpc: {
      erase_card_giving: () => {
        if (options.givingFails) throw new Error("gift lookup failed");
        return null;
      },
      erase_account: (args) => {
        const message = options.accountErrors?.[String(args.p_request_id)];
        if (message) throw new Error(message);
        return null;
      },
    },
  });
  Object.assign(database.client, {
    storage: {
      from: (bucket: string) => ({
        remove: (paths: string[]) => {
          if (
            options.storageFails ||
            (options.inboxStorageFails && bucket === "receipt-inbox")
          ) {
            return Promise.resolve({ error: { message: "storage is down" } });
          }
          removed.push(...paths);
          return Promise.resolve({ error: null });
        },
      }),
    },
  });
  return { ...database, removed };
}

Deno.test("stops gifts first, then deletes files and the account", async () => {
  const { client, rpcCalls, removed } = setUp({
    requests: [makeRequest("r1")],
    exports: [
      { user_id: "user-of-r1", storage_path: "user-of-r1/export.json" },
      { user_id: "user-of-r1", storage_path: null },
      { user_id: "someone-else", storage_path: "someone-else/export.json" },
    ],
    receiptInbox: [
      {
        id: "in-1",
        user_id: "user-of-r1",
        storage_path: "user-of-r1/in-1.bin",
        expires_at: TOMORROW,
      },
      {
        id: "in-2",
        user_id: "someone-else",
        storage_path: "someone-else/in-2.bin",
        expires_at: TOMORROW,
      },
    ],
  });
  const run = await runErasure(client);
  assertEquals(rpcCalls, [
    { name: "erase_card_giving", args: { p_user_id: "user-of-r1" } },
    { name: "erase_account", args: { p_request_id: "r1" } },
  ]);
  assertEquals(removed, ["user-of-r1/export.json", "user-of-r1/in-1.bin"]);
  assertEquals([run.processed, run.succeeded, run.failed], [1, 1, 0]);
});

Deno.test(
  "requeues erasure when receipt inbox file deletion fails",
  async () => {
    const { client, rpcCalls, tables } = setUp({
      requests: [makeRequest("r1")],
      receiptInbox: [
        {
          id: "in-1",
          user_id: "user-of-r1",
          storage_path: "user-of-r1/in-1.bin",
          expires_at: TOMORROW,
        },
      ],
      inboxStorageFails: true,
    });
    const run = await runErasure(client);
    assertEquals(run.failed, 1);
    assertEquals(rpcCalls, [
      { name: "erase_card_giving", args: { p_user_id: "user-of-r1" } },
    ]);
    assertEquals(tables.erasure_requests[0].status, "pending");
  },
);

Deno.test("removes expired unopened receipt inbox emails", async () => {
  const { client, removed, tables } = setUp({
    requests: [],
    receiptInbox: [
      {
        id: "expired-1",
        user_id: "u1",
        storage_path: "u1/expired-1.bin",
        expires_at: YESTERDAY,
      },
      {
        id: "fresh-1",
        user_id: "u2",
        storage_path: "u2/fresh-1.bin",
        expires_at: TOMORROW,
      },
    ],
  });
  const run = await runErasure(client);
  assertEquals(run.cleanup.expiredReceiptInbox, 1);
  assertEquals(removed, ["u1/expired-1.bin"]);
  assertEquals(tables.receipt_inbox.length, 1);
  assertEquals(tables.receipt_inbox[0].id, "fresh-1");
});

Deno.test("leaves requests that are waiting, cancelled or done", async () => {
  const { client, rpcCalls } = setUp({
    requests: [
      makeRequest("waiting", { scheduled_deletion_date: TOMORROW }),
      makeRequest("cancelled", { status: "cancelled" }),
      makeRequest("done", { status: "completed" }),
    ],
  });
  assertEquals((await runErasure(client)).processed, 0);
  assertEquals(rpcCalls, []);
});

Deno.test(
  "takes up a request that an earlier run left unfinished",
  async () => {
    const { client } = setUp({
      requests: [makeRequest("r1", { status: "processing" })],
    });
    assertEquals((await runErasure(client)).succeeded, 1);
  },
);

Deno.test("puts a failed request back and goes on with the next", async () => {
  const { client, tables } = setUp({
    requests: [makeRequest("r1"), makeRequest("r2")],
    accountErrors: { r1: "must be erased by hand" },
  });
  const run = await runErasure(client);
  const message = "Could not delete account: must be erased by hand";
  assertEquals([run.succeeded, run.failed], [1, 1]);
  assertEquals(run.failures, [{ requestId: "r1", error: message }]);
  assertEquals(tables.erasure_requests[0].status, "pending");
  assertEquals(tables.erasure_requests[0].error_message, message);
});

Deno.test(
  "keeps the account when a monthly gift could not be stopped",
  async () => {
    const { client, rpcCalls } = setUp({
      requests: [makeRequest("r1")],
      givingFails: true,
    });
    assertEquals((await runErasure(client)).failed, 1);
    assertEquals(
      rpcCalls.map((call) => call.name),
      ["erase_card_giving"],
    );
  },
);

Deno.test(
  "keeps the account when an export file could not be deleted",
  async () => {
    const { client, rpcCalls } = setUp({
      requests: [makeRequest("r1")],
      exports: [{ user_id: "user-of-r1", storage_path: "file.json" }],
      storageFails: true,
    });
    assertEquals((await runErasure(client)).failed, 1);
    assertEquals(
      rpcCalls.map((call) => call.name),
      ["erase_card_giving"],
    );
  },
);

Deno.test("deletes expired sign-in challenges and old exports", async () => {
  const { client, tables } = setUp({
    requests: [],
    exports: [
      { id: "old", status: "expired", requested_at: "2020-01-01T00:00:00Z" },
      { id: "new", status: "expired", requested_at: YESTERDAY },
      { id: "ready", status: "ready", requested_at: "2020-01-01T00:00:00Z" },
    ],
  });
  tables.passkey_challenges = [
    { id: "expired", expires_at: YESTERDAY },
    { id: "valid", expires_at: TOMORROW },
  ];
  const run = await runErasure(client);
  assertEquals(run.cleanup, {
    expiredPasskeyChallenges: 1,
    expiredExports: 0,
    staleExportRequests: 1,
    expiredReceiptInbox: 0,
  });
  assertEquals(
    tables.export_requests.map((row) => row.id),
    ["new", "ready"],
  );
});

Deno.test("deletes the files of expired links, and only those", async () => {
  const { client, tables, removed } = setUp({
    requests: [],
    exports: [
      {
        id: "old",
        status: "ready",
        expires_at: YESTERDAY,
        storage_path: "a",
        requested_at: YESTERDAY,
      },
      {
        id: "new",
        status: "ready",
        expires_at: TOMORROW,
        storage_path: "b",
        requested_at: YESTERDAY,
      },
    ],
  });
  assertEquals((await runErasure(client)).cleanup.expiredExports, 1);
  assertEquals(removed, ["a"]);
  assertEquals(
    tables.export_requests.map((row) => row.status),
    ["expired", "ready"],
  );
});

Deno.test("closes exports that were cut off", async () => {
  const { client, tables } = setUp({
    requests: [],
    exports: [
      { id: "cut-off", status: "processing", requested_at: YESTERDAY },
      {
        id: "running",
        status: "processing",
        requested_at: new Date().toISOString(),
      },
    ],
  });
  await runErasure(client);
  assertEquals(
    tables.export_requests.map((row) => row.status),
    ["failed", "processing"],
  );
});

Deno.test("skips a request that is cancelled during the run", async () => {
  const requests = [makeRequest("r1"), makeRequest("r2")];
  const { client, rpcCalls } = setUp({ requests });
  const callDatabase = client.rpc.bind(client);
  Object.assign(client, {
    rpc: (name: string, args: Row) => {
      requests[1].status = "cancelled";
      return callDatabase(name, args);
    },
  });
  const run = await runErasure(client);
  assertEquals([run.processed, run.succeeded, run.failed], [1, 1, 0]);
  assertEquals(rpcCalls.length, 2);
  assertEquals(requests[1].status, "cancelled");
});
