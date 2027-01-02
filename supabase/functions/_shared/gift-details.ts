/**
 * The gift part of a request: what is given, to whom, and the consent.
 * @module _shared/gift-details
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { FIAT_MAXIMUM, fiatMinimumError } from "./fiat-minimums.ts";
import { HttpError, type JsonBody } from "./json-endpoint.ts";
import { type GiftCurrency, isGiftCurrency, toMajorUnits } from "./money.ts";

export type GivingType = "direct" | "cef" | "cif";

/** Who receives the gift */
export interface Recipient {
  givingType: GivingType;
  charityId: string | null;
  causeId: string | null;
  fundId: string | null;
}

/** How much is given */
export interface GiftAmount {
  giftMinor: number;
  currency: GiftCurrency;
}

/** Agreement to a text, such as Art. 9(2)(a) GDPR consent, given before any payment */
export interface Consent {
  version: string;
  locale: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIVING_TYPES: readonly string[] = ["direct", "cef", "cif"];

/**
 * Read an optional id
 * @param body - Request body
 * @param key - Property name
 * @returns The id, or null when absent
 */
function readId(body: JsonBody, key: string): string | null {
  const value = body[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new HttpError(400, `Invalid ${key}`);
  }
  return value;
}

/**
 * Read who receives the gift. Exactly one recipient, of the kind that
 * givingType names, so that a gift is never stored under two of them.
 * @param body - Request body
 * @returns Recipient
 */
export function readRecipient(body: JsonBody): Recipient {
  const givingType = body.givingType ?? "direct";
  if (typeof givingType !== "string" || !GIVING_TYPES.includes(givingType)) {
    throw new HttpError(400, "Invalid givingType");
  }
  const recipient: Recipient = {
    givingType: givingType as GivingType,
    charityId: readId(body, "charityId"),
    causeId: readId(body, "causeId"),
    fundId: readId(body, "fundId"),
  };
  const required = {
    direct: recipient.charityId,
    cef: recipient.fundId,
    cif: recipient.causeId,
  }[recipient.givingType];
  if (!required) {
    throw new HttpError(400, "The gift needs a charity, cause or fund");
  }
  const { charityId, causeId, fundId } = recipient;
  if ([charityId, causeId, fundId].filter(Boolean).length > 1) {
    throw new HttpError(400, "The gift can have only one recipient");
  }
  return recipient;
}

/**
 * Find the account behind a public charity page or a charity account id
 * @param supabase - Service-role client
 * @param charityId - charity_profiles.id, or profiles.id of a charity
 * @returns profiles.id, or null when the page is not verified and claimed
 */
async function findCharityAccount(
  supabase: SupabaseClient,
  charityId: string,
): Promise<string | null> {
  const { data: page, error } = await supabase
    .from("charity_profiles")
    .select("status, claimed_by")
    .eq("id", charityId)
    .maybeSingle();
  if (error) throw error;
  if (page && (page.status !== "verified" || !page.claimed_by)) return null;

  const { data: account, error: accountError } = await supabase
    .from("profiles")
    .select("id")
    .eq(page ? "user_id" : "id", page ? page.claimed_by : charityId)
    .eq("type", "charity")
    .maybeSingle();
  if (accountError) throw accountError;
  return account?.id ?? null;
}

/**
 * Whether a charity may receive gifts. A suspended or rejected charity keeps
 * its "verified" page, so the account's own standing is checked as well.
 * @param supabase - Service-role client
 * @param charityId - charity_profiles.id, or profiles.id of a charity
 * @returns True when the charity is claimed, verified and active
 */
async function canReceiveGifts(
  supabase: SupabaseClient,
  charityId: string,
): Promise<boolean> {
  const accountId = await findCharityAccount(supabase, charityId);
  if (!accountId) return false;
  const { data, error } = await supabase.rpc("is_verified_charity_profile", {
    p_profile_id: accountId,
  });
  if (error) throw error;
  return data === true;
}

/**
 * Check that a cause is open and return its charity
 * @param supabase - Service-role client
 * @param causeId - causes.id
 * @returns The id of the charity that runs the cause
 */
async function readCauseCharity(
  supabase: SupabaseClient,
  causeId: string,
): Promise<string> {
  const { data, error } = await supabase
    .from("causes")
    .select("charity_id")
    .eq("id", causeId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(400, "Cause not found");
  return data.charity_id;
}

/**
 * Check that the named charity, cause or fund can receive gifts now
 * @param supabase - Service-role client
 * @param recipient - Recipient from the request
 */
export async function assertRecipientAcceptsGifts(
  supabase: SupabaseClient,
  recipient: Recipient,
): Promise<void> {
  const charityId = recipient.causeId
    ? await readCauseCharity(supabase, recipient.causeId)
    : recipient.charityId;
  if (charityId && !(await canReceiveGifts(supabase, charityId))) {
    throw new HttpError(400, "This charity cannot receive gifts yet");
  }
  if (recipient.fundId) {
    const { data, error } = await supabase
      .from("portfolio_funds")
      .select("id")
      .eq("id", recipient.fundId)
      .eq("status", "active")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(400, "Fund not found");
  }
}

/**
 * Read the gift amount. The limits apply to the gift, before fee cover.
 * @param body - Request body with giftMinor and currency
 * @returns Amount and currency
 */
export function readGiftAmount(body: JsonBody): GiftAmount {
  const { giftMinor, currency } = body;
  if (typeof currency !== "string" || !isGiftCurrency(currency)) {
    throw new HttpError(400, "This currency is not supported");
  }
  if (!Number.isSafeInteger(giftMinor) || (giftMinor as number) <= 0) {
    throw new HttpError(400, "giftMinor must be a positive whole number");
  }
  const gift = giftMinor as number;
  const major = toMajorUnits(gift, currency);
  const minimumError = fiatMinimumError(major, currency);
  if (minimumError) throw new HttpError(400, minimumError);
  if (major > FIAT_MAXIMUM) {
    throw new HttpError(400, `Maximum donation is ${FIAT_MAXIMUM} ${currency}`);
  }
  return { giftMinor: gift, currency };
}

/**
 * Read which text the donor agreed to
 * @param value - art9Consent or terms from the request
 * @returns Consent, or null when it was not given
 */
export function readConsent(value: unknown): Consent | null {
  const { version, locale } = (value ?? {}) as Partial<
    Record<keyof Consent, unknown>
  >;
  if (typeof version !== "string" || typeof locale !== "string") return null;
  return version && locale ? { version, locale } : null;
}
