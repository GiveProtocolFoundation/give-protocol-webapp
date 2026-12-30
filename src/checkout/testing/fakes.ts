import type { CheckoutConfig } from "../config";
import type { StoredOrder } from "../storedOrders";

export const CHARITY_ID = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";

export const config: CheckoutConfig = {
  supabaseUrl: "https://project.supabase.test",
  supabaseKey: "public-key",
};

export const storedOrder: StoredOrder = {
  orderId: "GP-1",
  transactionId: "987",
  checkoutToken: "token-1",
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  charityName: "Green Earth",
  formUrl: `/checkout?charity=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
};

type Reply = { status?: number; body: unknown } | Error;

/** Requests received by the fake backend */
export interface FakeRequest {
  path: string;
  body: Record<string, unknown>;
  authorization: string;
}

/**
 * Replace fetch with a fake backend
 * @param replies - Replies by last part of the path; the last one repeats
 * @returns Requests received so far
 */
export function fakeBackend(replies: Record<string, Reply[]>): FakeRequest[] {
  const requests: FakeRequest[] = [];
  /** Answers one request */
  const fakeFetch = (
    url: string,
    init: { body?: string; headers: Record<string, string> },
  ): Promise<unknown> => {
    const path = new URL(url).pathname.split("/").pop() ?? "";
    requests.push({
      path,
      body: init.body ? JSON.parse(init.body) : {},
      authorization: init.headers.Authorization,
    });
    const queue = replies[path];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    if (!reply || reply instanceof Error) {
      return Promise.reject(reply ?? new Error(`No reply for ${path}`));
    }
    const { status = 200, body } = reply;
    return Promise.resolve({
      ok: status < 400,
      status,
      json: () => Promise.resolve(body),
    });
  };
  global.fetch = fakeFetch as unknown as typeof fetch;
  return requests;
}

/**
 * Answer of helcim-create-checkout
 * @param orderId - Our number for the payment
 * @param totalMinor - Total computed by the server
 * @returns Reply
 */
export function orderReply(orderId: string, totalMinor = 2500): Reply {
  return {
    body: {
      orderId,
      checkoutToken: `token-${orderId}`,
      paymentToken: `payment-${orderId}`,
      expiresAt: storedOrder.expiresAt,
      totalMinor,
    },
  };
}
