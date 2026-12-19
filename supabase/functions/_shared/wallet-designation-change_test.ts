/**
 * Run with: deno test supabase/functions/_shared/wallet-designation-change_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  findLiveChangeConfirmation,
  startWalletChange,
  type StartChangeArgs,
} from "./wallet-designation-change.ts";

interface RecordedCall {
  table: string;
  op: "select" | "update" | "insert";
  payload?: Record<string, unknown>;
  filters: Array<[string, string, unknown]>;
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

type Responder = (call: RecordedCall) => QueryResult;

/**
 * Builds a stand-in for the Supabase query builder that records every query
 * and answers it through `respond`.
 * @param respond - Returns the result for a finished query
 * @returns The fake client and the list of recorded queries
 */
function fakeClient(respond: Responder): {
  client: SupabaseClient;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  /**
   * Starts a recorded query on one table.
   * @param table - Table name
   * @returns A chainable, awaitable query
   */
  function from(table: string) {
    const call: RecordedCall = { table, op: "select", filters: [] };
    calls.push(call);
    const builder = {
      select() {
        return builder;
      },
      update(payload: Record<string, unknown>) {
        call.op = "update";
        call.payload = payload;
        return builder;
      },
      insert(payload: Record<string, unknown>) {
        call.op = "insert";
        call.payload = payload;
        return builder;
      },
      eq(column: string, value: unknown) {
        call.filters.push(["eq", column, value]);
        return builder;
      },
      is(column: string, value: unknown) {
        call.filters.push(["is", column, value]);
        return builder;
      },
      gt(column: string, value: unknown) {
        call.filters.push(["gt", column, value]);
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      maybeSingle() {
        return Promise.resolve(respond(call));
      },
      then(
        onFulfilled: (value: QueryResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) {
        return Promise.resolve(respond(call)).then(onFulfilled, onRejected);
      },
    };
    return builder;
  }
  return { client: { from } as unknown as SupabaseClient, calls };
}

/**
 * Change arguments for a charity whose confirmation email cannot be sent.
 * @param client - Fake service client
 * @returns Arguments for startWalletChange
 */
function changeArgs(client: SupabaseClient): StartChangeArgs {
  return {
    serviceClient: client,
    supabaseUrl: "http://127.0.0.1:9",
    supabaseServiceKey: "service-key",
    resendApiKey: "resend-key",
    publicAppUrl: "https://app.example",
    profile: {
      id: "profile-1",
      name: "Charity",
      authorized_signer_email: "signer@example.org",
      second_contact_email: null,
      wallet_address: "0xold",
    },
    candidateAddress: "0xnew",
    walletKind: "eoa",
    chainId: 8453,
    initiatedBy: { id: "user-1", email: "user@example.org" },
    signature: "0xsig",
    message: "designate",
    ip: null,
    userAgent: null,
  };
}

/**
 * Whether a recorded query filters `column` with `eq` to `value`.
 * @param call - Recorded query
 * @param column - Column name
 * @param value - Expected value
 * @returns True when the filter is present
 */
function hasEq(call: RecordedCall, column: string, value: unknown): boolean {
  return call.filters.some(
    ([kind, name, filterValue]) =>
      kind === "eq" && name === column && filterValue === value,
  );
}

Deno.test(
  "findLiveChangeConfirmation returns the live link's expiry",
  async () => {
    const { client } = fakeClient(() => ({
      data: [{ expires_at: "2026-12-20T00:00:00Z" }],
      error: null,
    }));
    assertEquals(
      await findLiveChangeConfirmation(client, "profile-1", "0xnew"),
      "2026-12-20T00:00:00Z",
    );
  },
);

Deno.test(
  "findLiveChangeConfirmation returns null with no live link",
  async () => {
    const { client } = fakeClient(() => ({ data: [], error: null }));
    assertEquals(
      await findLiveChangeConfirmation(client, "profile-1", "0xnew"),
      null,
    );
  },
);

Deno.test(
  "an expired pending change is cleared, then the new one claims the slot",
  async () => {
    const { client, calls } = fakeClient((call) => {
      if (call.table === "charity_profiles" && call.op === "select") {
        return {
          data: {
            wallet_designation_status: "active",
            pending_wallet_address: "0xstale",
          },
          error: null,
        };
      }
      if (call.table === "wallet_designation_confirmations") {
        return { data: [], error: null };
      }
      if (call.table === "charity_profiles" && call.op === "update") {
        return { data: [{ id: "profile-1" }], error: null };
      }
      return { data: null, error: null };
    });

    // The email step fails (no server), which is fine: this test is about the
    // release and the claim that happen before it.
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("offline"));
    try {
      await assertRejects(() => startWalletChange(changeArgs(client)));
    } finally {
      globalThis.fetch = originalFetch;
    }

    const profileUpdates = calls.filter(
      (call) => call.table === "charity_profiles" && call.op === "update",
    );
    assertEquals(profileUpdates[0].payload?.pending_wallet_address, null);
    assertEquals(
      hasEq(profileUpdates[0], "pending_wallet_address", "0xstale"),
      true,
    );
    assertEquals(profileUpdates[1].payload?.pending_wallet_address, "0xnew");
    const expiredRow = calls.find(
      (call) =>
        call.table === "charity_wallet_designations_history" &&
        call.payload?.action === "expired",
    );
    assertEquals(expiredRow?.payload?.new_address, "0xstale");
  },
);

Deno.test("a pending change with a live link is not cleared", async () => {
  const { client, calls } = fakeClient((call) => {
    if (call.table === "charity_profiles" && call.op === "select") {
      return {
        data: {
          wallet_designation_status: "active",
          pending_wallet_address: "0xlive",
        },
        error: null,
      };
    }
    if (call.table === "wallet_designation_confirmations") {
      return { data: [{ expires_at: "2099-01-01T00:00:00Z" }], error: null };
    }
    // The claim matches no row because 0xlive still holds the slot.
    return { data: [], error: null };
  });

  assertEquals(await startWalletChange(changeArgs(client)), false);
  const profileUpdates = calls.filter(
    (call) => call.table === "charity_profiles" && call.op === "update",
  );
  assertEquals(profileUpdates.length, 1);
  assertEquals(profileUpdates[0].payload?.pending_wallet_address, "0xnew");
});

Deno.test(
  "a change whose email fails frees the slot and voids its link",
  async () => {
    const { client, calls } = fakeClient((call) => {
      if (call.table === "charity_profiles" && call.op === "select") {
        return {
          data: {
            wallet_designation_status: "active",
            pending_wallet_address: null,
          },
          error: null,
        };
      }
      if (call.table === "charity_profiles" && call.op === "update") {
        return { data: [{ id: "profile-1" }], error: null };
      }
      return { data: null, error: null };
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("offline"));
    try {
      await assertRejects(() => startWalletChange(changeArgs(client)));
    } finally {
      globalThis.fetch = originalFetch;
    }

    const rollback = calls.filter(
      (call) => call.table === "charity_profiles" && call.op === "update",
    )[1];
    assertEquals(rollback.payload?.pending_wallet_address, null);
    assertEquals(hasEq(rollback, "pending_wallet_address", "0xnew"), true);
    const voided = calls.find(
      (call) =>
        call.table === "wallet_designation_confirmations" &&
        call.op === "update",
    );
    assertEquals(
      hasEq(voided as RecordedCall, "candidate_address", "0xnew"),
      true,
    );
  },
);
