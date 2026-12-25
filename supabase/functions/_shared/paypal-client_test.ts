/**
 * Run with: deno test supabase/functions/_shared/paypal-client_test.ts
 */
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { createPayPalClient, PayPalError } from "./paypal-client.ts";

const CONFIG = { clientId: "id", clientSecret: "secret", mode: undefined };

/**
 * Build a client whose API calls all get one answer
 * @param answer - Produces the answer to every call except the token call
 * @returns The client and the requests it sent
 */
function clientWith(answer: () => Response) {
  const sent: Array<{ url: string; headers: Headers; body: unknown }> = [];
  const client = createPayPalClient(CONFIG, (input, init) => {
    const url = String(input);
    sent.push({ url, headers: new Headers(init?.headers), body: init?.body });
    return Promise.resolve(
      url.endsWith("/token")
        ? Response.json({ access_token: "token", expires_in: 32400 })
        : answer(),
    );
  });
  return { client, sent };
}

Deno.test("the access token is reused and the request id is sent", async () => {
  const { client, sent } = clientWith(() => Response.json({ id: "O1" }));
  await client.captureOrder("O1", "request-1");
  await client.getOrder("O1");
  assertEquals(
    sent.map((entry) => new URL(entry.url).pathname),
    [
      "/v1/oauth2/token",
      "/v2/checkout/orders/O1/capture",
      "/v2/checkout/orders/O1",
    ],
  );
  assertEquals(new URL(sent[0].url).host, "api-m.sandbox.paypal.com");
  assertEquals(sent[1].headers.get("PayPal-Request-Id"), "request-1");
});

Deno.test("only a 422 that is not a repeat counts as a refusal", async () => {
  /** Capture against one answer and return the error */
  const fail = async (status: number, issue: string) => {
    const { client } = clientWith(() =>
      Response.json({ details: [{ issue }] }, { status }),
    );
    const error = await assertRejects(
      () => client.captureOrder("O1", "request-1"),
      PayPalError,
    );
    return error.isRefusal;
  };
  assertEquals(await fail(422, "INSTRUMENT_DECLINED"), true);
  assertEquals(await fail(422, "ORDER_ALREADY_CAPTURED"), false);
  assertEquals(await fail(422, "CAPTURE_FULLY_REFUNDED"), false);
  assertEquals(await fail(500, "INTERNAL_SERVER_ERROR"), false);
});

Deno.test("a lost connection is not a refusal", async () => {
  const { client } = clientWith(() => {
    throw new TypeError("connection reset");
  });
  const error = await assertRejects(
    () => client.captureOrder("O1", "request-1"),
    PayPalError,
  );
  assertEquals(error.status, null);
  assertEquals(error.isRefusal, false);
});

Deno.test("a webhook is checked with its body unchanged", async () => {
  const signature = {
    auth_algo: "SHA256withRSA",
    cert_url: "https://api.paypal.com/cert",
    transmission_id: "T-1",
    transmission_sig: "signature",
    transmission_time: "2026-12-23T00:00:00Z",
  };
  // Writing this JSON again would change both numbers and the spaces.
  const rawEvent = '{ "id":"WH-1", "amount": 25.00, "big": 1e2 }';
  const { client, sent } = clientWith(() =>
    Response.json({ verification_status: "SUCCESS" }),
  );
  assertEquals(await client.isWebhookGenuine(signature, "W-1", rawEvent), true);
  const body = String(sent[1].body);
  assertEquals(body.endsWith(`,"webhook_event":${rawEvent}}`), true);
  assertEquals(JSON.parse(body).webhook_id, "W-1");
  assertEquals(JSON.parse(body).transmission_sig, "signature");

  const refused = clientWith(() =>
    Response.json({ verification_status: "FAILURE" }),
  );
  assertEquals(
    await refused.client.isWebhookGenuine(signature, "W-1", rawEvent),
    false,
  );
});

Deno.test(
  "deleting a saved payment method accepts an empty answer",
  async () => {
    const { client, sent } = clientWith(
      () => new Response(null, { status: 204 }),
    );
    await client.deletePaymentToken("token-1");
    assertEquals(
      new URL(sent[1].url).pathname,
      "/v3/vault/payment-tokens/token-1",
    );
    const gone = clientWith(() => Response.json({}, { status: 404 }));
    await gone.client.deletePaymentToken("token-1");
    assertEquals(await gone.client.hasPaymentToken("token-1"), false);
    const down = clientWith(() => Response.json({}, { status: 500 }));
    await assertRejects(
      () => down.client.deletePaymentToken("token-1"),
      PayPalError,
    );
  },
);
