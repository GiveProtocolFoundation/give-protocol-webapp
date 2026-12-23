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
  const sent: Array<{ url: string; headers: Headers }> = [];
  const client = createPayPalClient(CONFIG, (input, init) => {
    const url = String(input);
    sent.push({ url, headers: new Headers(init?.headers) });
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
