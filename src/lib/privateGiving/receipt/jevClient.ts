/**
 * Browser client for the optional Private Giving Records Jev relay Edge
 * Function (`private-giving-jev`).
 *
 * Only runs when `isPrivateGivingJevEnabled()` is true AND the donor has
 * reviewed the redacted receipt text and ticked separate affirmative consent.
 * Errors are mapped to fixed `PrivateGivingError` codes so receipt content can
 * never leak into logs or error monitoring.
 * @module lib/privateGiving/receipt/jevClient
 */

import { ENV } from "@/config/env";
import { supabase } from "@/lib/supabase";
import { isPrivateGivingJevEnabled } from "../constants";
import { PrivateGivingError } from "../errors";
import type { PrefilledField } from "./receiptExtract";
import type { GiftRecordV1 } from "../recordSchema";
import {
  buildJevReceiptRequest,
  MAX_REDACTED_RECEIPT_CHARS,
  type JevResponsePayload,
} from "./jevQuestions";
import { applyJevAnswers, extractJevCandidates } from "./jevSuggest";

export interface RequestJevSuggestionsOptions {
  /** Optional custom fetch implementation for unit tests */
  fetchImpl?: typeof fetch;
  /** Optional explicit bearer token override for unit tests */
  accessToken?: string | null;
}

/**
 * Obtain the signed-in user's current access token without logging errors
 * @param overrideToken - Optional test override token
 * @returns Bearer access token
 * @throws PrivateGivingError jev_unavailable when no session exists
 */
async function resolveAccessToken(
  overrideToken?: string | null,
): Promise<string> {
  if (overrideToken) return overrideToken;
  try {
    const { data, error } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (error || !token) {
      throw new PrivateGivingError("jev_unavailable");
    }
    return token;
  } catch (err) {
    throw err instanceof PrivateGivingError
      ? err
      : new PrivateGivingError("jev_unavailable");
  }
}

/**
 * Send donor-approved redacted receipt text to the zero-log relay Edge Function
 * and map calibrated `jev-1.16.0` answers into draft form suggestions.
 * @param approvedRedactedText - Exact redacted text reviewed and approved by the donor
 * @param options - Optional fetch and token overrides for testing
 * @returns Validated draft record suggestions and the set of pre-filled fields
 * @throws PrivateGivingError jev_rate_limited or jev_unavailable
 */
export async function requestJevSuggestions(
  approvedRedactedText: string,
  options: RequestJevSuggestionsOptions = {},
): Promise<{
  record: GiftRecordV1;
  prefilled: Set<PrefilledField>;
}> {
  if (!isPrivateGivingJevEnabled()) {
    throw new PrivateGivingError("jev_unavailable");
  }

  const trimmed = approvedRedactedText
    .trim()
    .slice(0, MAX_REDACTED_RECEIPT_CHARS);
  if (!trimmed || !ENV.SUPABASE_URL || !ENV.SUPABASE_ANON_KEY) {
    throw new PrivateGivingError("jev_unavailable");
  }

  const token = await resolveAccessToken(options.accessToken);
  const candidates = extractJevCandidates(trimmed);
  const payload = buildJevReceiptRequest(trimmed, candidates);

  let response: Response;
  try {
    response = await (options.fetchImpl ?? globalThis.fetch)(
      `${ENV.SUPABASE_URL}/functions/v1/private-giving-jev`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: ENV.SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        body: JSON.stringify(payload),
      },
    );
  } catch {
    throw new PrivateGivingError("jev_unavailable");
  }

  if (response.status === 429) {
    throw new PrivateGivingError("jev_rate_limited");
  }
  if (!response.ok) {
    throw new PrivateGivingError("jev_unavailable");
  }

  let body: Partial<JevResponsePayload>;
  try {
    body = (await response.json()) as Partial<JevResponsePayload>;
  } catch {
    throw new PrivateGivingError("jev_unavailable");
  }

  if (
    !body ||
    typeof body.answers !== "object" ||
    body.answers === null ||
    Array.isArray(body.answers)
  ) {
    throw new PrivateGivingError("jev_unavailable");
  }

  return applyJevAnswers({ answers: body.answers }, candidates);
}
