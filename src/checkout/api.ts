/** Calls from the checkout page to our own backend */
import type { CheckoutConfig } from "./config";
import type { GiftCurrency } from "./gift";

const TIMEOUT_MS = 30_000;

export type PaymentMethod = "card" | "paypal" | "venmo";

/** Body of paypal-create-order */
export interface OrderRequest {
  method: PaymentMethod;
  giftMinor: number;
  currency: GiftCurrency;
  coverFees: boolean;
  givingType: "direct";
  charityId: string;
  donor: { name: string; email: string };
  art9Consent: { version: string; locale: string };
}

/** Answer of paypal-create-order */
export interface OrderResponse {
  orderId: string;
  checkoutToken: string;
  expiresAt: string;
  totalMinor: number;
}

/** Answer of paypal-capture-order */
export interface CaptureResponse {
  status: "recorded" | "pending" | "failed";
  reason?: string;
  transactionId?: string | null;
  totalMinor: number;
  currency: string;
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
 * Look up the name of a charity. The name never comes from the page address,
 * where anyone could write a different one.
 * @param config - Settings
 * @param charityId - Id of the charity page
 * @returns Name, or null when there is no such charity
 */
export async function fetchCharityName(
  config: CheckoutConfig,
  charityId: string,
): Promise<string | null> {
  const query = new URLSearchParams({
    select: "name",
    id: `eq.${charityId}`,
  });
  const rows = await request<{ name: string }[]>(
    config,
    `/rest/v1/charity_profiles?${query}`,
  );
  return rows[0]?.name ?? null;
}
