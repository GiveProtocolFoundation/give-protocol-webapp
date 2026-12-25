/** Showing, cancelling and restarting monthly card gifts */
import { getEnv } from "@/config/env";
import { supabase } from "@/lib/supabase";

const FUNCTION_NAME = "manage-fiat-subscription";

/** A monthly gift, as manage-fiat-subscription describes it */
export interface MonthlyGift {
  id: string;
  recipient: string;
  totalMinor: number;
  currency: string;
  paymentMethod: "card" | "paypal";
  cardBrand: string | null;
  cardLastFour: string | null;
  status: "awaiting_token" | "active" | "paused" | "cancelled";
  /** Null unless the gift is active */
  nextChargeAt: string | null;
  /** Next attempt after a failed payment */
  retryAt: string | null;
  /** A payment that has already started may still complete */
  isPaymentUnderway: boolean;
  canResume: boolean;
}

export type MonthlyGiftChange = "cancel" | "resume";

interface ManageRequest {
  action: "list" | MonthlyGiftChange;
  giftId?: string;
  token?: string;
}

/**
 * Read the gifts from an answer
 * @param answer - Response body
 * @returns The gifts
 * @throws When the answer is an error
 */
function readGifts(answer: unknown): MonthlyGift[] {
  const { success, gifts, error } = (answer ?? {}) as {
    success?: boolean;
    gifts?: MonthlyGift[];
    error?: string;
  };
  if (!success || !gifts) throw new Error(error ?? "No answer");
  return gifts;
}

/**
 * Send a request with the token of an email link. Test builds keep card gifts
 * in a separate database, like the checkout page.
 * @param request - Action and token
 * @returns The gift of the link
 */
async function sendWithLink(request: ManageRequest): Promise<MonthlyGift[]> {
  const url =
    getEnv("VITE_CHECKOUT_SUPABASE_URL") || getEnv("VITE_SUPABASE_URL");
  const key =
    getEnv("VITE_CHECKOUT_SUPABASE_KEY") ||
    getEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    getEnv("VITE_SUPABASE_ANON_KEY");
  const response = await fetch(`${url}/functions/v1/${FUNCTION_NAME}`, {
    method: "POST",
    headers: {
      apikey: `${key}`,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  return readGifts(await response.json());
}

/**
 * Send a request as the signed-in donor
 * @param request - Action and gift
 * @returns The donor's gifts that are not cancelled
 */
async function sendSignedIn(request: ManageRequest): Promise<MonthlyGift[]> {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, {
    body: request,
  });
  if (error) throw error;
  return readGifts(data);
}

/**
 * Load the gift of an email link
 * @param token - Token of the link
 * @returns The gift, or an empty list when it no longer exists
 */
export function loadLinkedGift(token: string): Promise<MonthlyGift[]> {
  return sendWithLink({ action: "list", token });
}

/**
 * Cancel or restart the gift of an email link
 * @param token - Token of the link
 * @param action - What to do
 * @returns The gift after the change
 */
export function changeLinkedGift(
  token: string,
  action: MonthlyGiftChange,
): Promise<MonthlyGift[]> {
  return sendWithLink({ action, token });
}

/**
 * Load the monthly gifts of the signed-in donor. Asks the database first, so
 * that donors without a monthly gift cause no function call.
 * @returns Gifts that are not cancelled
 */
export async function loadMyGifts(): Promise<MonthlyGift[]> {
  const { data, error } = await supabase
    .from("fiat_subscriptions")
    .select("id")
    .neq("status", "cancelled")
    .limit(1);
  if (error) throw error;
  if (!data?.length) return [];
  return sendSignedIn({ action: "list" });
}

/**
 * Cancel or restart one of the signed-in donor's gifts
 * @param giftId - Monthly gift
 * @param action - What to do
 * @returns The donor's gifts after the change
 */
export function changeMyGift(
  giftId: string,
  action: MonthlyGiftChange,
): Promise<MonthlyGift[]> {
  return sendSignedIn({ action, giftId });
}
