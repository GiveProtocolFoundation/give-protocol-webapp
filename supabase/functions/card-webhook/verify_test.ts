/**
 * Unit tests for Helcim webhook verification. The expected signature was
 * computed independently with Python's hmac/hashlib, not with this module.
 *
 * Run with: deno test supabase/functions/card-webhook/verify_test.ts
 */

import { assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { computeSignature, verifyHelcimWebhook } from "./verify.ts";

const TOKEN = "Z2l2ZS1wcm90b2NvbC10ZXN0LXZlcmlmaWVyLWtleSE=";
const ID = "msg_2gq5VYqF4DlzM66mCpaXtsEBAkp";
const TS = "1716412291";
const BODY = '{"id":"25764674","type":"cardTransaction"}';
const SIG = "ztYxzx9BDcNd9ZvBG+noZXOC7TxgiYBJprT+ids1YKw=";
const NOW = 1716412291 + 60;

Deno.test("matches an independently computed signature", async () => {
  assertEquals(await computeSignature(TOKEN, ID, TS, BODY), SIG);
});

Deno.test("accepts a valid delivery, among several signatures", async () => {
  const result = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: TS, signature: `v2,abc v1,${SIG}` },
    BODY,
    NOW,
  );
  assertEquals(result, { ok: true });
});

Deno.test("accepts a whsec_-prefixed token", async () => {
  const result = await verifyHelcimWebhook(
    `whsec_${TOKEN}`,
    { id: ID, timestamp: TS, signature: `v1,${SIG}` },
    BODY,
    NOW,
  );
  assertEquals(result.ok, true);
});

Deno.test("rejects a modified body", async () => {
  const result = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: TS, signature: `v1,${SIG}` },
    BODY.replace("25764674", "25764675"),
    NOW,
  );
  assertEquals(result, { ok: false, reason: "signature mismatch" });
});

Deno.test("rejects missing headers", async () => {
  const result = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: TS, signature: null },
    BODY,
    NOW,
  );
  assertEquals(result.ok, false);
});

Deno.test("accepts a retry a day later but not after the window", async () => {
  const ok = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: TS, signature: `v1,${SIG}` },
    BODY,
    1716412291 + 34 * 3600,
  );
  assertEquals(ok.ok, true);
  const stale = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: TS, signature: `v1,${SIG}` },
    BODY,
    1716412291 + 49 * 3600,
  );
  assertEquals(stale, {
    ok: false,
    reason: "webhook-timestamp outside tolerance",
  });
});

Deno.test("rejects a non-numeric timestamp", async () => {
  const result = await verifyHelcimWebhook(
    TOKEN,
    { id: ID, timestamp: "abc", signature: `v1,${SIG}` },
    BODY,
    NOW,
  );
  assertEquals(result, { ok: false, reason: "invalid webhook-timestamp" });
});
