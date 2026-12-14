/**
 * Run with: deno test supabase/functions/_shared/passkey-origins_test.ts
 */
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  DEFAULT_PASSKEY_ORIGIN,
  resolveExpectedOrigins,
} from "./passkey-origins.ts";

const APK_ORIGIN =
  "android:apk-key-hash:47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU";

/**
 * Whether an origin passes, the way @simplewebauthn/server compares it.
 * @param expected - Resolved expected origin(s)
 * @param origin - Origin reported in clientDataJSON
 * @returns True when accepted
 */
function accepts(expected: string | string[], origin: string): boolean {
  return Array.isArray(expected)
    ? expected.includes(origin)
    : expected === origin;
}

Deno.test("list unset: falls back to PASSKEY_ORIGIN exactly", () => {
  assertEquals(
    resolveExpectedOrigins({ origin: "https://staging.giveprotocol.io" }),
    "https://staging.giveprotocol.io",
  );
  assertEquals(
    resolveExpectedOrigins({ allowedOrigins: null, origin: null }),
    DEFAULT_PASSKEY_ORIGIN,
  );
  assertEquals(resolveExpectedOrigins({}), "https://giveprotocol.io");
});

Deno.test("list blank: falls back to PASSKEY_ORIGIN exactly", () => {
  assertEquals(
    resolveExpectedOrigins({
      allowedOrigins: " , ",
      origin: "https://giveprotocol.io",
    }),
    "https://giveprotocol.io",
  );
});

Deno.test("list set: accepts each listed origin", () => {
  const expected = resolveExpectedOrigins({
    allowedOrigins: ` https://giveprotocol.io , ${APK_ORIGIN} `,
    origin: "https://ignored.example",
  });
  assertEquals(expected, ["https://giveprotocol.io", APK_ORIGIN]);
  assert(accepts(expected, "https://giveprotocol.io"));
  assert(accepts(expected, APK_ORIGIN));
});

Deno.test("list set: an unlisted origin is rejected", () => {
  const expected = resolveExpectedOrigins({
    allowedOrigins: `https://giveprotocol.io,${APK_ORIGIN}`,
  });
  assert(!accepts(expected, "https://localhost"));
  assert(!accepts(expected, "https://ignored.example"));
  assert(!accepts(expected, "android:apk-key-hash:someOtherSigningKey"));
});

Deno.test("list set: PASSKEY_ORIGIN is not added implicitly", () => {
  const expected = resolveExpectedOrigins({
    allowedOrigins: APK_ORIGIN,
    origin: "https://giveprotocol.io",
  });
  assert(!accepts(expected, "https://giveprotocol.io"));
});
