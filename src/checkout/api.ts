/** Calls from the checkout page to our own backend */
import {
  FOUNDATION_NAME,
  withRecommendation,
} from "../../supabase/functions/_shared/foundation.ts";
import type { CheckoutConfig } from "./config";
import type { GiftCurrency, GiftRecipient } from "./gift";

const TIMEOUT_MS = 30_000;

export type PaymentMethod =
  "card" | "paypal" | "venmo" | "google_pay" | "apple_pay";

/** Who receives the gift, as paypal-create-order names them */
export type OrderRecipient =
  | { givingType: "direct"; charityId: string }
  | { givingType: "cef"; fundId: string };

/** The gift as sent to paypal-create-order, before a method is chosen */
export type GiftRequest = OrderRecipient & {
  giftMinor: number;
  currency: GiftCurrency;
  coverFees: boolean;
  donor: { name: string; email: string };
  art9Consent: { version: string; locale: string };
} & Partial<MonthlyRequest>;

/** What a monthly gift adds to the request */
export interface MonthlyRequest {
  donationType: "subscription";
  /** The donor's agreement to be charged every month */
  monthlyTerms: { version: string; locale: string };
}

/** Body of paypal-create-order */
export type OrderRequest = GiftRequest & { method: PaymentMethod };

/** Answer of paypal-create-order */
export interface OrderResponse {
  orderId: string;
  checkoutToken: string;
  expiresAt: string;
  totalMinor: number;
}

/** The monthly gift that a first payment started */
export interface MonthlyGift {
  /** "active" once PayPal has saved the payment method */
  status: string;
  nextChargeAt: string;
}

/** Answer of paypal-capture-order */
export interface CaptureResponse {
  status: "recorded" | "pending" | "failed";
  reason?: string;
  transactionId?: string | null;
  totalMinor: number;
  currency: string;
  monthly?: MonthlyGift | null;
}

/** An answer from our backend that is not a success */
export class ApiError extends Error {
  readonly status: number;

  /**
   * Create the error
   * @param status - HTTP status
   * @param message - What went wrong
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Send a request and read the JSON answer
 * @param config - Settings
 * @param path - Path on the Supabase host
 * @param init - Request options
 * @param accessToken - Sign-in token of the donor, if any
 * @returns Parsed answer
 */
export async function request<Answer>(
  config: CheckoutConfig,
  path: string,
  init: { method?: string; body?: string } = {},
  accessToken = config.supabaseKey,
): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(controller.abort.bind(controller), TIMEOUT_MS);
  try {
    const response = await fetch(`${config.supabaseUrl}${path}`, {
      ...init,
      headers: {
        apikey: config.supabaseKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
    });
    const answer = await response.json();
    if (!response.ok) {
      throw new ApiError(response.status, String(answer?.error ?? "Error"));
    }
    return answer as Answer;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Create the PayPal order for a gift
 * @param config - Settings
 * @param order - The gift, donor and consent
 * @param accessToken - Sign-in token of the donor, if any
 * @returns Order id and the token that finishes it
 */
export function createOrder(
  config: CheckoutConfig,
  order: OrderRequest,
  accessToken?: string,
): Promise<OrderResponse> {
  return request(
    config,
    "/functions/v1/paypal-create-order",
    { method: "POST", body: JSON.stringify(order) },
    accessToken,
  );
}

/**
 * Take the payment of an approved order. Repeating the call never charges twice.
 * @param config - Settings
 * @param order - Order id and token
 * @returns Result
 */
export function captureOrder(
  config: CheckoutConfig,
  { orderId, checkoutToken }: { orderId: string; checkoutToken: string },
): Promise<CaptureResponse> {
  return request(config, "/functions/v1/paypal-capture-order", {
    method: "POST",
    body: JSON.stringify({ orderId, checkoutToken }),
  });
}

/**
 * Look up the name of the recipient. The name never comes from the page address,
 * where anyone could write a different one.
 * @param config - Settings
 * @param recipient - Charity or fund from the link
 * @returns Name, or null when there is no such charity or active fund
 */
export async function fetchRecipientName(
  config: CheckoutConfig,
  { type, id }: GiftRecipient,
): Promise<string | null> {
  const query = new URLSearchParams({
    select: "name",
    id: `eq.${id}`,
    ...(type === "fund" && { status: "eq.active" }),
  });
  const table = type === "fund" ? "portfolio_funds" : "charity_profiles";
  const rows = await request<{ name: string }[]>(
    config,
    `/rest/v1/${table}?${query}`,
  );
  if (!rows[0]) return null;
  const { name } = rows[0];
  return type === "fund" ? withRecommendation(FOUNDATION_NAME, name) : name;
}
