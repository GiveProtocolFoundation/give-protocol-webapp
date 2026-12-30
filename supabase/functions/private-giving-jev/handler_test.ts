/**
 * Unit tests for `private-giving-jev` zero-log relay Edge Function.
 * Run with: deno test supabase/functions/private-giving-jev/handler_test.ts
 */

import {
  assertEquals,
  assertExists,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  createEphemeralRateLimiter,
  handlePrivateGivingJev,
  PINNED_JEV_MODEL,
  type RelayDependencies,
} from "./handler.ts";

const VALID_PAYLOAD = {
  model: "jev-1.16.0",
  state: {
    receipt_text:
      "Thank you for your gift to Hope Kitchen! Donation amount: $100.00. EIN 12-3456789.",
  },
  questions: {
    states_deductible_amount: {
      type: "noul",
      instructions:
        "Does `receipt_text` explicitly state a tax-deductible amount?",
      criteria: {
        true: "Explicitly labels a currency figure as deductible.",
        false: "Does not label any figure as deductible.",
      },
    },
    gift_amount: {
      type: "choice",
      instructions: "Which amount in `receipt_text` is the donation amount?",
      criteria: {
        usd_100_00: "USD 100.00",
        usd_5_00: "USD 5.00",
      },
    },
  },
};

function buildRequest(
  body: unknown,
  headers: Record<string, string> = {},
  method = "POST",
): Request {
  return new Request("https://api.giveprotocol.io/functions/v1/private-giving-jev", {
    method,
    headers: {
      Origin: "https://giveprotocol.io",
      Authorization: "Bearer valid-user-jwt",
      "CF-Connecting-IP": "198.51.100.42",
      "X-Forwarded-For": "198.51.100.42",
      "User-Agent": "DonorBrowser/1.0",
      "Content-Type": "application/json",
      ...headers,
    },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

function createDeps(overrides: Partial<RelayDependencies> = {}): {
  deps: RelayDependencies;
  sent: Request[];
} {
  const sent: Request[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    sent.push(new Request(input as string, init));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          model: PINNED_JEV_MODEL,
          answers: {
            states_deductible_amount: { type: "noul", noul: 0.12 },
            gift_amount: {
              type: "choice",
              choice: "usd_100_00",
              confidence: 0.91,
              probabilities: { usd_100_00: 0.95, usd_5_00: 0.05 },
            },
          },
          usage: { input_tokens: 90, output_tokens: 12 },
        }),
        { status: 200 },
      ),
    );
  };

  const deps: RelayDependencies = {
    enabled: true,
    typesafeApiKey: "ts_live_secret_key",
    verifyUser: (token) =>
      Promise.resolve(token === "valid-user-jwt" ? "user-uuid-123" : null),
    rateLimiter: createEphemeralRateLimiter({ userMax: 3, globalMax: 10 }),
    fetchImpl,
    allowedOrigins: ["https://giveprotocol.io"],
    ...overrides,
  };
  return { deps, sent };
}

Deno.test("returns 503 when disabled (off by default) or missing API key", async () => {
  const { deps: disabledDeps, sent } = createDeps({ enabled: false });
  const res1 = await handlePrivateGivingJev(
    buildRequest(VALID_PAYLOAD),
    disabledDeps,
  );
  assertEquals(res1.status, 503);
  assertEquals(sent.length, 0);

  const { deps: missingKeyDeps } = createDeps({ typesafeApiKey: null });
  const res2 = await handlePrivateGivingJev(
    buildRequest(VALID_PAYLOAD),
    missingKeyDeps,
  );
  assertEquals(res2.status, 503);
});

Deno.test("rejects unauthenticated requests with 401 before touching TypeSafe", async () => {
  const { deps, sent } = createDeps();
  const res = await handlePrivateGivingJev(
    buildRequest(VALID_PAYLOAD, { Authorization: "Bearer expired-token" }),
    deps,
  );
  assertEquals(res.status, 401);
  assertEquals(sent.length, 0);
});

Deno.test("rejects unpinned models (such as jev-latest) and any user metadata fields", async () => {
  const { deps, sent } = createDeps();

  const latestModelRes = await handlePrivateGivingJev(
    buildRequest({ ...VALID_PAYLOAD, model: "jev-latest" }),
    deps,
  );
  assertEquals(latestModelRes.status, 400);

  const extraFieldRes = await handlePrivateGivingJev(
    buildRequest({ ...VALID_PAYLOAD, user_id: "user-uuid-123" }),
    deps,
  );
  assertEquals(extraFieldRes.status, 400);

  const extraStateKeyRes = await handlePrivateGivingJev(
    buildRequest({
      ...VALID_PAYLOAD,
      state: { receipt_text: "Gift $10", donor_email: "a@b.com" },
    }),
    deps,
  );
  assertEquals(extraStateKeyRes.status, 400);
  assertEquals(sent.length, 0);
});

Deno.test("relays pinned jev-1.16.0 request to TypeSafe with NO user ID, IP address, or metadata, and logs nothing", async () => {
  const consoleCalls: unknown[][] = [];
  const origLog = console.log;
  const origError = console.error;
  const origWarn = console.warn;
  console.log = (...args: unknown[]) => consoleCalls.push(args);
  console.error = (...args: unknown[]) => consoleCalls.push(args);
  console.warn = (...args: unknown[]) => consoleCalls.push(args);

  try {
    const { deps, sent } = createDeps();
    const res = await handlePrivateGivingJev(buildRequest(VALID_PAYLOAD), deps);
    assertEquals(res.status, 200);
    assertEquals(res.headers.get("Cache-Control"), "no-store");

    assertEquals(sent.length, 1);
    const outbound = sent[0];
    assertEquals(outbound.url, "https://api.typesafe.ai/v1/systemone");
    assertEquals(
      outbound.headers.get("Authorization"),
      "Bearer ts_live_secret_key",
    );
    // Ensure client IP, donor auth token, and user-agent headers were NOT forwarded
    assertEquals(outbound.headers.get("cf-connecting-ip"), null);
    assertEquals(outbound.headers.get("x-forwarded-for"), null);
    assertEquals(outbound.headers.get("cookie"), null);

    const outboundBody = await outbound.json();
    assertEquals(outboundBody.model, "jev-1.16.0");
    assertEquals(Object.keys(outboundBody).sort(), [
      "model",
      "questions",
      "state",
    ]);
    assertEquals(Object.keys(outboundBody.state), ["receipt_text"]);
    const serialized = JSON.stringify(outboundBody);
    assertEquals(serialized.includes("user-uuid-123"), false);
    assertEquals(serialized.includes("198.51.100.42"), false);

    // Response strips usage/unknown fields and returns sanitized answers only
    const responseBody = await res.json();
    assertEquals(Object.keys(responseBody), ["answers"]);
    assertEquals(responseBody.answers.states_deductible_amount, {
      type: "noul",
      noul: 0.12,
    });
    assertEquals(responseBody.answers.gift_amount, {
      type: "choice",
      choice: "usd_100_00",
      probabilities: { usd_100_00: 0.95, usd_5_00: 0.05 },
    });

    // Zero console logs emitted
    assertEquals(consoleCalls.length, 0);
  } finally {
    console.log = origLog;
    console.error = origError;
    console.warn = origWarn;
  }
});

Deno.test("enforces ephemeral in-memory rate limit per user with Retry-After header", async () => {
  const { deps, sent } = createDeps({
    rateLimiter: createEphemeralRateLimiter({
      userMax: 2,
      globalMax: 10,
      windowMs: 60_000,
    }),
  });

  const first = await handlePrivateGivingJev(buildRequest(VALID_PAYLOAD), deps);
  const second = await handlePrivateGivingJev(
    buildRequest(VALID_PAYLOAD),
    deps,
  );
  const third = await handlePrivateGivingJev(buildRequest(VALID_PAYLOAD), deps);

  assertEquals(first.status, 200);
  assertEquals(second.status, 200);
  assertEquals(third.status, 429);
  assertExists(third.headers.get("Retry-After"));
  assertEquals(sent.length, 2);
});
