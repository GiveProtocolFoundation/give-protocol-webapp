/**
 * Signed links that let a donor manage a monthly gift without signing in.
 * @module _shared/monthly-gift-link
 */

import { hmacHex, isSameSecret } from "./secure-token.ts";

/**
 * What a link allows. Receipts are often forwarded, so theirs can only show and
 * cancel the gift. Emails about a failed payment can also start it again.
 */
export type LinkPurpose = "cancel" | "manage";

const PAGE_URL = "https://giveprotocol.io/monthly-gift";

/**
 * Sign a link
 * @param secret - SUBSCRIPTION_LINK_SECRET
 * @param giftId - fiat_subscriptions.id
 * @param purpose - What the link allows
 * @returns Signature
 */
function sign(
  secret: string,
  giftId: string,
  purpose: LinkPurpose,
): Promise<string> {
  return hmacHex(secret, `monthly-gift:${purpose}:${giftId}`);
}

/**
 * Create a link to the page that manages one monthly gift. The token is behind
 * the #, so browsers do not send it to web servers.
 * @param secret - SUBSCRIPTION_LINK_SECRET, or undefined when not configured
 * @param giftId - fiat_subscriptions.id
 * @param purpose - What the link allows
 * @returns The link, or null without a secret
 */
export async function createGiftLink(
  secret: string | undefined,
  giftId: string,
  purpose: LinkPurpose,
): Promise<string | null> {
  if (!secret) return null;
  const signature = await sign(secret, giftId, purpose);
  return `${PAGE_URL}#${giftId}.${purpose}.${signature}`;
}

/**
 * Check the token of a link
 * @param secret - SUBSCRIPTION_LINK_SECRET, or undefined when not configured
 * @param token - Token from the request
 * @returns The gift and what the link allows, or null when it is not genuine
 */
export async function readGiftToken(
  secret: string | undefined,
  token: unknown,
): Promise<{ giftId: string; purpose: LinkPurpose } | null> {
  if (!secret || typeof token !== "string") return null;
  const [giftId, purpose, signature] = token.split(".");
  if (!signature || (purpose !== "cancel" && purpose !== "manage")) return null;
  const expected = await sign(secret, giftId, purpose);
  return isSameSecret(signature, expected) ? { giftId, purpose } : null;
}
