/**
 * Run with: deno test supabase/functions/_shared/wallet-designation-promote_test.ts
 */
import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createFakeDatabase, type Row } from "./testing/fake-supabase.ts";
import { promoteToPendingEmail } from "./wallet-designation-promote.ts";

/** The profile as both of two simultaneous submissions loaded it. */
const LOADED = {
  id: "charity-1",
  name: "Test Charity",
  authorized_signer_email: "signer@example.org",
  second_contact_email: null,
  wallet_address: null,
  wallet_designation_status: "unset",
  pending_wallet_address: null,
};

/**
 * Submit a first wallet for a profile that now looks like `current`.
 * @param current - What changed since the profile was loaded
 * @returns The outcome, the stored profile, and what was written and sent
 */
async function submitAgainst(current: Row) {
  const { client, tables } = createFakeDatabase({
    tables: { charity_profiles: [{ ...LOADED, ...current }] },
  });
  const requests: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request) => {
    requests.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(Response.json([], { status: 201 }));
  };
  try {
    const recorded = await promoteToPendingEmail({
      serviceClient: client,
      publicAppUrl: "https://giveprotocol.io",
      supabaseUrl: "https://db.example",
      supabaseServiceKey: "service-key",
      resendApiKey: "resend-key",
      profile: LOADED,
      candidateAddress: "0xnew",
      walletKind: "eoa",
      chainId: 8453,
      initiatedBy: { id: "user-1", email: "owner@example.org" },
      signature: "0xsig",
      message: "message",
      ip: null,
      userAgent: null,
    });
    return {
      recorded,
      profile: tables.charity_profiles[0],
      history: tables.charity_wallet_designations_history ?? [],
      requests,
    };
  } finally {
    globalThis.fetch = realFetch;
  }
}

Deno.test("records a first wallet and emails the signer", async () => {
  const result = await submitAgainst({});
  assertEquals(result.recorded, true);
  assertEquals(
    result.profile.wallet_designation_status,
    "pending_email_confirmation",
  );
  assertEquals(result.profile.pending_wallet_address, "0xnew");
  assertEquals(result.history.length, 1);
  assertEquals(
    result.requests.some((url) => new URL(url).hostname === "api.resend.com"),
    true,
  );
});

for (const status of [
  "pending_email_confirmation",
  "pending_initial_cooldown",
]) {
  Deno.test(
    `leaves a wallet that reached ${status} meanwhile alone`,
    async () => {
      const result = await submitAgainst({
        wallet_designation_status: status,
        pending_wallet_address: "0xfirst",
      });
      assertEquals(result.recorded, false);
      assertEquals(result.profile.wallet_designation_status, status);
      assertEquals(result.profile.pending_wallet_address, "0xfirst");
      assertEquals(result.history.length, 0);
      assertEquals(result.requests, []);
    },
  );
}
