import { jest } from "@jest/globals";
import type { CheckoutConfig } from "../config";
import type {
  CardFieldsState,
  CardResult,
  CardSession,
  PayPalSdk,
  WalletCallbacks,
  WalletSession,
} from "../paypal/types";
import type { StoredOrder } from "../storedOrders";

export const CHARITY_ID = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";

export const config: CheckoutConfig = {
  payPalClientId: "client",
  payPalOrigin: "https://paypal.test",
  supabaseUrl: "https://project.supabase.test",
  supabaseKey: "public-key",
};

export const storedOrder: StoredOrder = {
  orderId: "ORDER-1",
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
 * Answer of paypal-create-order
 * @param orderId - Order id
 * @param totalMinor - Total computed by the server
 * @returns Reply
 */
export function orderReply(orderId: string, totalMinor = 2500): Reply {
  return {
    body: {
      orderId,
      checkoutToken: `token-${orderId}`,
      expiresAt: storedOrder.expiresAt,
      totalMinor,
    },
  };
}

/** A PayPal SDK whose answers the test controls */
export interface FakeSdk {
  sdk: PayPalSdk;
  /** Results of the next card submissions */
  cardResults: CardResult[];
  submittedOrders: string[];
  /** Report whether the card fields are complete */
  setCardValid: (isValid: boolean) => void;
  /** Callbacks of the latest PayPal or Venmo session */
  wallet: { callbacks?: WalletCallbacks };
  startWallet: jest.Mock<WalletSession["start"]>;
}

/**
 * Create a fake PayPal SDK and put it on the page
 * @param eligible - Methods offered to the donor
 * @returns Controls of the fake
 */
export function fakePayPal(
  eligible: string[] = ["paypal", "advanced_cards"],
): FakeSdk {
  let report: (event: { data: CardFieldsState }) => void = jest.fn();
  const fake: Omit<FakeSdk, "sdk"> = {
    cardResults: [],
    submittedOrders: [],
    /** Reports every field as complete or not */
    setCardValid(isValid) {
      const field = { isValid };
      report({ data: { number: field, expiry: field, cvv: field } });
    },
    wallet: {},
    startWallet: jest.fn<WalletSession["start"]>(),
  };
  const cardSession: CardSession = {
    createCardFieldsComponent: () =>
      Object.assign(document.createElement("div"), { destroy: jest.fn() }),
    /** Keeps the callback of the page */
    on(_event, callback) {
      report = callback;
    },
    /** Gives the next result, or success */
    submit(orderId) {
      fake.submittedOrders.push(orderId);
      return Promise.resolve(
        fake.cardResults.shift() ?? { state: "succeeded" },
      );
    },
    destroy: jest.fn(),
  };
  /** Creates a PayPal or Venmo session */
  const createWallet = (callbacks: WalletCallbacks): WalletSession => {
    fake.wallet.callbacks = callbacks;
    return { start: fake.startWallet, destroy: jest.fn() };
  };
  const sdk: PayPalSdk = {
    findEligibleMethods: () =>
      Promise.resolve({ isEligible: (source) => eligible.includes(source) }),
    createCardFieldsOneTimePaymentSession: () => cardSession,
    createPayPalOneTimePaymentSession: createWallet,
    createVenmoOneTimePaymentSession: createWallet,
  };
  return { ...fake, sdk };
}
