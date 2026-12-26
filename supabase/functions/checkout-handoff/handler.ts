/**
 * Creating and redeeming links from the phone apps to the web checkout.
 * @module checkout-handoff/handler
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import {
  identifyDonor,
  loadDonor,
  maskEmail,
  rejectClientDonorId,
} from "../_shared/donor-identity.ts";
import {
  assertRecipientAcceptsGifts,
  readConsent,
  readGiftAmount,
  readRecipient,
} from "../_shared/gift-details.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { limitAttempts } from "../_shared/payment-rate-limit.ts";
import { resolveNames } from "../_shared/receipt-context.ts";
import { createToken, isToken, sha256Hex } from "../_shared/secure-token.ts";

const PLATFORMS: readonly unknown[] = ["android", "ios"];
const MAX_ATTEMPTS = 30;
/** How long the web page may use the redeemed token */
const CHECKOUT_TOKEN_MS = 60 * 60 * 1000;

/**
 * Read the gift the Android app may prefill. Apple's rules leave the amount
 * to the website, so anything the iOS app sends about it is dropped.
 * @param body - Request body
 * @returns Columns for checkout_handoffs
 */
function readPrefill(body: JsonBody): JsonBody {
  if (body.platform === "ios") return {};
  const prefill: JsonBody = {};
  if (body.giftMinor !== undefined) {
    const { giftMinor, currency } = readGiftAmount(body);
    prefill.gift_minor = giftMinor;
    prefill.currency = currency;
  }
  if (typeof body.coverFees === "boolean") prefill.cover_fees = body.coverFees;
  const consent = readConsent(body.art9Consent);
  if (consent) {
    prefill.consent_version = consent.version;
    prefill.consent_locale = consent.locale;
    prefill.consented_at = new Date().toISOString();
  }
  return prefill;
}

/**
 * Create a single-use link token for the app
 * @param context - Database and settings
 * @param req - Request, with the app's sign-in token for a signed-in donor
 * @param body - Request body
 * @returns The token, shown only once
 */
async function createHandoff(
  context: FunctionContext,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  if (!PLATFORMS.includes(body.platform)) {
    throw new HttpError(400, "platform must be android or ios");
  }
  const recipient = readRecipient(body);
  const prefill = readPrefill(body);
  const donor = await identifyDonor(context.supabase, req);
  await assertRecipientAcceptsGifts(context.supabase, recipient);

  const token = createToken();
  const { data, error } = await context.supabase
    .from("checkout_handoffs")
    .insert({
      token_hash: await sha256Hex(token),
      platform: body.platform,
      donor_id: donor?.id ?? null,
      giving_type: recipient.givingType,
      charity_id: recipient.charityId,
      cause_id: recipient.causeId,
      fund_id: recipient.fundId,
      ...prefill,
    })
    .select("expires_at")
    .single();
  if (error) throw error;
  return { handoffToken: token, expiresAt: data.expires_at };
}

/**
 * Exchange a link token for a token that is good for this one gift
 * @param context - Database and settings
 * @param body - Request body with the link token
 * @returns The gift to show, and the checkout token
 */
async function redeemHandoff(
  context: FunctionContext,
  body: JsonBody,
): Promise<JsonBody> {
  const { supabase } = context;
  if (!isToken(body.handoffToken)) throw new HttpError(400, "Invalid link");

  const now = new Date();
  const checkoutToken = createToken();
  const checkoutExpiresAt = new Date(
    now.getTime() + CHECKOUT_TOKEN_MS,
  ).toISOString();
  // One conditional update, so two tabs cannot both redeem the link.
  const { data: handoff, error } = await supabase
    .from("checkout_handoffs")
    .update({
      redeemed_at: now.toISOString(),
      checkout_token_hash: await sha256Hex(checkoutToken),
      checkout_expires_at: checkoutExpiresAt,
    })
    .eq("token_hash", await sha256Hex(body.handoffToken))
    .is("redeemed_at", null)
    .gt("expires_at", now.toISOString())
    .select("*")
    .maybeSingle();
  if (error) throw error;
  if (!handoff) {
    throw new HttpError(410, "This link has expired. Please start again.");
  }

  const donor = handoff.donor_id
    ? await loadDonor(supabase, handoff.donor_id)
    : null;
  const names = await resolveNames(supabase, {
    charityId: handoff.charity_id ?? undefined,
    causeId: handoff.cause_id ?? undefined,
    fundId: handoff.fund_id ?? undefined,
    amountUsd: 0,
    donationType: "one-time",
  });

  return {
    checkoutToken,
    expiresAt: checkoutExpiresAt,
    platform: handoff.platform,
    donor: donor && {
      signedIn: true,
      maskedEmail: donor.email && maskEmail(donor.email),
    },
    givingType: handoff.giving_type,
    charityId: handoff.charity_id,
    causeId: handoff.cause_id,
    fundId: handoff.fund_id,
    ...names,
    giftMinor: handoff.gift_minor,
    currency: handoff.currency,
    coverFees: handoff.cover_fees,
    hasConsent: handoff.consent_version !== null,
  };
}

/**
 * Handle a checkout-handoff request
 * @param context - Database and settings
 * @param req - Incoming request
 * @param body - Request body; action is "create" or "redeem"
 * @returns Response body
 */
export async function handleHandoff(
  context: FunctionContext,
  req: Request,
  body: JsonBody,
): Promise<JsonBody> {
  rejectClientDonorId(body);
  await limitAttempts(
    context.supabase,
    req,
    "handoff",
    MAX_ATTEMPTS,
    context.serviceKey,
  );
  if (body.action === "create") return createHandoff(context, req, body);
  if (body.action === "redeem") return redeemHandoff(context, body);
  throw new HttpError(400, "action must be create or redeem");
}
