/** Calls from the checkout page to our own backend */
import {
  FOUNDATION_NAME,
  withRecommendation,
} from "../../supabase/functions/_shared/foundation.ts";
import type { TermsAcceptance } from "@/constants/terms";
import type { CheckoutConfig } from "./config";
import type { GiftCurrency, GiftRecipient } from "./gift";

const TIMEOUT_MS = 30_000;

/** Who receives the gift, as helcim-create-checkout names them */
export type OrderRecipient =
  | { givingType: "direct"; charityId: string }
  | { givingType: "cef"; fundId: string };

/** Body of helcim-create-checkout */
export type GiftRequest = OrderRecipient & {
  giftMinor: number;
  currency: GiftCurrency;
  coverFees: boolean;
  donor: { name: string; email: string };
  /** The donor agreed that the charity gets the name and email */
  shareContact: boolean;
  art9Consent: { version: string; locale: string };
  terms: TermsAcceptance;
};

/** Answer of helcim-create-checkout */
export interface CheckoutResponse {
  /** Our number for the payment, also shown to us by Helcim */
  orderId: string;
  /** Proves to our backend that this browser started the payment */
  checkoutToken: string;
  /** Opens Helcim's payment window */
  paymentToken: string;
  expiresAt: string;
  totalMinor: number;
}

/** Answer of helcim-confirm-payment */
export interface ConfirmResponse {
  status: "recorded" | "pending" | "failed";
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
 * Store a gift and prepare its payment
 * @param config - Settings
 * @param gift - The gift, donor and consent
 * @param accessToken - Sign-in token of the donor, if any
 * @returns Tokens for the payment window and for confirming the payment
 */
export function createCheckout(
  config: CheckoutConfig,
  gift: GiftRequest,
  accessToken?: string,
): Promise<CheckoutResponse> {
  return request(
    config,
    "/functions/v1/helcim-create-checkout",
    { method: "POST", body: JSON.stringify(gift) },
    accessToken,
  );
}

/**
 * Ask the server to check a payment with Helcim and record the gift. Asking
 * again is safe.
 * @param config - Settings
 * @param payment - Token of the payment, and Helcim's transaction id if known
 * @returns Result
 */
export function confirmPayment(
  config: CheckoutConfig,
  {
    checkoutToken,
    transactionId,
  }: { checkoutToken: string; transactionId?: string },
): Promise<ConfirmResponse> {
  return request(config, "/functions/v1/helcim-confirm-payment", {
    method: "POST",
    body: JSON.stringify({ checkoutToken, transactionId }),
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
