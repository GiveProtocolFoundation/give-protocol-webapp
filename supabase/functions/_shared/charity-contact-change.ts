/**
 * Changes to a charity's authorized representative or second contact, held for
 * 72 hours like a payout wallet (PPA v3.1 sections 3.7 and 4.3).
 *
 * Requesting tells the current contacts. The new contact then proves their
 * email address by opening a link, which starts the hold and sends the current
 * contacts a cancel link. applyDueContactChanges, run by the hourly job,
 * applies the change when the hold ends.
 * @module _shared/charity-contact-change
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  type ContactEmailDetails,
  type ContactEmailEnv,
  sendContactChangeApplied,
  sendContactChangeCancelled,
  sendContactChangeRequested,
  sendContactConfirmation,
  sendContactHoldStarted,
} from "./charity-contact-emails.ts";
import { HttpError, type JsonBody } from "./json-endpoint.ts";
import { screenAndRecordSanctions } from "./ofac-screening.ts";
import { textCurrentContacts, toDialable } from "./security-texts.ts";
import { createToken, isToken, sha256Hex } from "./secure-token.ts";
import { buildNoticeRecipients } from "./wallet-designation-recipients.ts";

export type ContactKind = "authorized_representative" | "second_contact";

const HOLD_MS = 72 * 60 * 60 * 1000;
const CONFIRM_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Each request emails an address the caller chose, so requests are limited.
 * This check only saves the later work: the database enforces the same limit
 * on insert, where simultaneous requests cannot slip past it.
 */
const MAX_REQUESTS_PER_DAY = 5;
const MAX_FIELD_LENGTH = 200;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UNIQUE_VIOLATION = "23505";
/** Raised by the limit_charity_contact_changes trigger. */
const DAILY_LIMIT_REACHED = "GP429";
const DAILY_LIMIT_MESSAGE = "Too many change requests. Try again tomorrow.";

const PROFILE_COLUMNS =
  "id, name, authorized_signer_name, authorized_signer_email, authorized_signer_phone, second_contact_name, second_contact_email, second_contact_phone, authorized_signer_text_consent_at";
const CHANGE_COLUMNS =
  "id, charity_profile_id, contact, new_name, new_email, effective_at";

interface ContactProfile {
  id: string;
  name: string;
  authorized_signer_name: string | null;
  authorized_signer_email: string | null;
  authorized_signer_phone: string | null;
  second_contact_name: string | null;
  second_contact_email: string | null;
  second_contact_phone: string | null;
  authorized_signer_text_consent_at: string | null;
}

interface ContactChange {
  id: string;
  charity_profile_id: string;
  contact: ContactKind;
  new_name: string;
  new_email: string;
  effective_at: string | null;
}

/** A validated request. */
export interface NewContact {
  contact: ContactKind;
  name: string;
  email: string;
  phone: string | null;
  /** The phone's owner ticked the box agreeing to security texts. */
  textConsent: boolean;
}

/** The signed-in account making a request. */
export interface Requester {
  id: string;
  email: string | null;
}

/** Outcome of applying one change. */
export interface AppliedContactChange {
  changeId: string;
  outcome: string;
}

/**
 * Throw when a query failed.
 * @param error - Error returned by the query
 * @param action - What the query was doing
 */
function assertOk(error: { message: string } | null, action: string): void {
  if (error) throw new Error(`Could not ${action}: ${error.message}`);
}

/**
 * Compare two email addresses.
 * @param left - First address
 * @param right - Second address
 * @returns True when they reach the same inbox
 */
function isSameEmail(left: string | null, right: string | null): boolean {
  return (
    (left ?? "").trim().toLowerCase() === (right ?? "").trim().toLowerCase()
  );
}

/**
 * Read a trimmed text field.
 * @param value - Value from the request
 * @returns The text, or an empty string
 */
function readText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Whether a value names one of the two contacts.
 * @param value - Value from the request
 * @returns True for a known contact
 */
export function isContactKind(value: unknown): value is ContactKind {
  return value === "authorized_representative" || value === "second_contact";
}

/**
 * Check the fields of a change request.
 * @param body - Request body
 * @returns The new contact
 * @throws HttpError when a field is missing or malformed
 */
export function parseNewContact(body: JsonBody): NewContact {
  if (!isContactKind(body.contact)) {
    throw new HttpError(400, "Unknown contact");
  }
  const name = readText(body.name);
  const email = readText(body.email);
  const phone = readText(body.phone);
  if (!name) throw new HttpError(400, "A name is required.");
  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, "A valid email address is required.");
  }
  if ([name, email, phone].some((text) => text.length > MAX_FIELD_LENGTH)) {
    throw new HttpError(400, "One of the fields is too long.");
  }
  const dialable = toDialable(phone);
  if (phone && !dialable) {
    throw new HttpError(
      400,
      "Enter a valid phone number. Outside the US and Canada, start with + and the country code.",
    );
  }
  const textConsent = dialable !== null && body.textConsent === true;
  // The second contact's number is kept for texts only, so not without consent.
  const keptPhone =
    body.contact === "second_contact" && !textConsent ? null : dialable;
  return {
    contact: body.contact,
    name,
    email,
    phone: keptPhone,
    textConsent,
  };
}

/**
 * What an email says about a change.
 * @param profile - Charity profile
 * @param change - The change
 * @returns Email details
 */
function emailDetails(
  profile: ContactProfile,
  change: Pick<ContactChange, "contact" | "new_name" | "new_email">,
): ContactEmailDetails {
  return {
    charityName: profile.name,
    contact: change.contact,
    newName: change.new_name,
    newEmail: change.new_email,
  };
}

/**
 * The charity's current contacts who can receive email.
 * @param profile - Charity profile
 * @returns Email addresses
 */
function currentContacts(profile: ContactProfile): string[] {
  return buildNoticeRecipients(
    profile.authorized_signer_email,
    profile.second_contact_email,
  );
}

/**
 * Load a charity profile.
 * @param client - Service-role client
 * @param column - Column to match
 * @param value - Value to match
 * @returns The profile, or null
 */
async function loadProfile(
  client: SupabaseClient,
  column: "id" | "claimed_by",
  value: string,
): Promise<ContactProfile | null> {
  const { data, error } = await client
    .from("charity_profiles")
    .select(PROFILE_COLUMNS)
    .eq(column, value)
    .maybeSingle();
  assertOk(error, "load the charity");
  return data as ContactProfile | null;
}

/**
 * Load the profile the signed-in account manages.
 * @param client - Service-role client
 * @param userId - Signed-in account
 * @returns The profile
 * @throws HttpError when the account manages none
 */
async function loadOwnProfile(
  client: SupabaseClient,
  userId: string,
): Promise<ContactProfile> {
  const profile = await loadProfile(client, "claimed_by", userId);
  if (!profile) {
    throw new HttpError(403, "This account doesn't manage a charity.");
  }
  return profile;
}

/**
 * Reject a change that changes nothing or that would leave one person as both
 * contacts.
 * @param profile - Current contacts
 * @param next - Requested contact
 * @throws HttpError when the change is not allowed
 */
function assertUsefulChange(profile: ContactProfile, next: NewContact): void {
  const isRep = next.contact === "authorized_representative";
  const current = isRep
    ? {
        name: profile.authorized_signer_name,
        email: profile.authorized_signer_email,
        // Giving the same number again is how it gets consent to texts.
        phone: profile.authorized_signer_text_consent_at
          ? profile.authorized_signer_phone
          : null,
      }
    : {
        name: profile.second_contact_name,
        email: profile.second_contact_email,
        phone: profile.second_contact_phone,
      };
  if (
    current.name === next.name &&
    isSameEmail(current.email, next.email) &&
    (current.phone ?? "") === (next.phone ?? "")
  ) {
    throw new HttpError(400, "These are already the details on file.");
  }
  const other = isRep
    ? profile.second_contact_email
    : profile.authorized_signer_email;
  if (isSameEmail(other, next.email)) {
    throw new HttpError(
      400,
      "The authorized representative and the second contact must use different email addresses.",
    );
  }
}

/**
 * Enforce the daily limit and the difference from the other contact's open
 * change.
 * @param client - Service-role client
 * @param profileId - Charity profile
 * @param next - Requested contact
 * @throws HttpError when the request is not allowed
 */
async function assertRequestAllowed(
  client: SupabaseClient,
  profileId: string,
  next: NewContact,
): Promise<void> {
  const { data, error } = await client
    .from("charity_contact_changes")
    .select("contact, new_email, status, created_at")
    .eq("charity_profile_id", profileId)
    .or(
      `created_at.gt.${new Date(Date.now() - DAY_MS).toISOString()},status.eq.hold`,
    );
  assertOk(error, "check earlier changes");
  const recent = (data ?? []) as Array<{
    contact: ContactKind;
    new_email: string;
    status: string;
    created_at: string;
  }>;
  const today = recent.filter(
    (row) => Date.parse(row.created_at) > Date.now() - DAY_MS,
  );
  if (today.length >= MAX_REQUESTS_PER_DAY) {
    throw new HttpError(429, DAILY_LIMIT_MESSAGE);
  }
  const clashes = recent.some(
    (row) =>
      row.contact !== next.contact &&
      ["pending_email_confirmation", "hold"].includes(row.status) &&
      isSameEmail(row.new_email, next.email),
  );
  if (clashes) {
    throw new HttpError(
      400,
      "The authorized representative and the second contact must use different email addresses.",
    );
  }
}

/**
 * Screen the new contact's name against the sanctions list, and refuse the
 * request when it matches or the check cannot run.
 * @param client - Service-role client
 * @param profile - Charity profile
 * @param name - New contact's name
 * @throws HttpError when the change must not go ahead
 */
async function assertNotSanctioned(
  client: SupabaseClient,
  profile: ContactProfile,
  name: string,
): Promise<void> {
  const { outcome, recorded } = await screenAndRecordSanctions(client, {
    charityProfileId: profile.id,
    flow: "charity_onboarding",
    orgName: profile.name,
    officers: [name],
  });
  if (outcome.flagged) {
    // Not 403: the web app reads that as "not your charity".
    throw new HttpError(
      422,
      "This contact was flagged by sanctions screening. Our compliance team has been notified.",
    );
  }
  if (outcome.status !== "passed" || !recorded) {
    throw new HttpError(
      503,
      "Sanctions screening is temporarily unavailable. Please try again shortly.",
    );
  }
}

/**
 * Record a change request, tell the current contacts and ask the new contact
 * to confirm their email address.
 * @param client - Service-role client
 * @param env - Email settings
 * @param requester - Signed-in account
 * @param next - Requested contact
 * @throws HttpError when the request is refused
 */
export async function requestContactChange(
  client: SupabaseClient,
  env: ContactEmailEnv,
  requester: Requester,
  next: NewContact,
): Promise<void> {
  const profile = await loadOwnProfile(client, requester.id);
  assertUsefulChange(profile, next);
  await assertRequestAllowed(client, profile.id, next);
  await assertNotSanctioned(client, profile, next.name);

  // A request whose link expired must not block a new one.
  const now = new Date();
  const { error: expireError } = await client
    .from("charity_contact_changes")
    .update({ status: "expired", resolved_at: now.toISOString() })
    .eq("charity_profile_id", profile.id)
    .eq("contact", next.contact)
    .eq("status", "pending_email_confirmation")
    .lte("confirm_expires_at", now.toISOString());
  assertOk(expireError, "clear an expired change");

  const token = createToken();
  const { data, error } = await client
    .from("charity_contact_changes")
    .insert({
      charity_profile_id: profile.id,
      contact: next.contact,
      new_name: next.name,
      new_email: next.email,
      new_phone: next.phone,
      // Only the box on the form counts; typing a number is not consent.
      text_consent_at: next.textConsent ? now.toISOString() : null,
      requested_by: requester.id,
      confirm_token_hash: await sha256Hex(token),
      confirm_expires_at: new Date(
        now.getTime() + CONFIRM_TTL_MS,
      ).toISOString(),
    })
    .select(CHANGE_COLUMNS)
    .single();
  if (error?.code === UNIQUE_VIOLATION) {
    throw new HttpError(
      409,
      "A change to this contact is already open. Cancel it before asking for another.",
    );
  }
  if (error?.code === DAILY_LIMIT_REACHED) {
    throw new HttpError(429, DAILY_LIMIT_MESSAGE);
  }
  assertOk(error, "record the change");
  const change = data as ContactChange;

  const details = emailDetails(profile, change);
  try {
    // The current contacts hear about it first: no notice, no change.
    await sendContactChangeRequested(
      env,
      currentContacts(profile),
      details,
      requester.email ?? "An account that manages this charity",
    );
    await sendContactConfirmation(env, details, token, next.phone);
  } catch (sendError) {
    console.error("Contact change emails failed:", sendError);
    await client
      .from("charity_contact_changes")
      .update({ status: "cancelled", resolved_at: new Date().toISOString() })
      .eq("id", change.id);
    throw new HttpError(502, "We couldn't send the emails. Please try again.");
  }
  await textCurrentContacts(client, profile.id, "contact_requested");
}

/**
 * Start the hold once the new contact opens their link.
 * @param client - Service-role client
 * @param env - Email settings
 * @param token - Token from the link
 * @returns When the change takes effect
 * @throws HttpError when the link is no longer valid
 */
export async function confirmContactChange(
  client: SupabaseClient,
  env: ContactEmailEnv,
  token: unknown,
): Promise<{ effectiveAt: string }> {
  if (!isToken(token)) throw new HttpError(400, "This link is not valid.");
  const startedAt = new Date();
  const effectiveAt = new Date(startedAt.getTime() + HOLD_MS);
  const cancelToken = createToken();

  const { data, error } = await client
    .from("charity_contact_changes")
    .update({
      status: "hold",
      hold_started_at: startedAt.toISOString(),
      effective_at: effectiveAt.toISOString(),
      cancel_token_hash: await sha256Hex(cancelToken),
    })
    .eq("confirm_token_hash", await sha256Hex(token))
    .eq("status", "pending_email_confirmation")
    .gt("confirm_expires_at", startedAt.toISOString())
    .select(CHANGE_COLUMNS)
    .maybeSingle();
  assertOk(error, "start the hold");
  if (!data) {
    throw new HttpError(400, "This link has expired or was already used.");
  }
  const change = data as ContactChange;

  try {
    const profile = await loadProfile(client, "id", change.charity_profile_id);
    if (!profile) throw new Error("Charity profile not found");
    await sendContactHoldStarted(
      env,
      currentContacts(profile),
      emailDetails(profile, change),
      effectiveAt,
      cancelToken,
    );
  } catch (sendError) {
    // The hold only counts if the current contacts were told how to cancel,
    // so put the request back and let the link be opened again.
    console.error("Contact hold notice failed:", sendError);
    await client
      .from("charity_contact_changes")
      .update({
        status: "pending_email_confirmation",
        hold_started_at: null,
        effective_at: null,
        cancel_token_hash: null,
      })
      .eq("id", change.id)
      .eq("status", "hold");
    throw new HttpError(
      502,
      "We couldn't notify the current contacts. Please open the link again in a few minutes.",
    );
  }
  await textCurrentContacts(
    client,
    change.charity_profile_id,
    "contact_hold_started",
  );
  return { effectiveAt: effectiveAt.toISOString() };
}

/**
 * Tell the current contacts about a cancelled change. The cancellation stands
 * even when the email fails.
 * @param client - Service-role client
 * @param env - Email settings
 * @param change - The cancelled change
 */
async function announceCancelled(
  client: SupabaseClient,
  env: ContactEmailEnv,
  change: ContactChange,
): Promise<void> {
  try {
    const profile = await loadProfile(client, "id", change.charity_profile_id);
    if (!profile) return;
    await sendContactChangeCancelled(
      env,
      currentContacts(profile),
      emailDetails(profile, change),
    );
  } catch (error) {
    console.error("Contact cancellation email failed:", error);
  }
}

/**
 * Cancel a change from the link in the hold notice.
 * @param client - Service-role client
 * @param env - Email settings
 * @param token - Token from the link
 * @throws HttpError when there is nothing left to cancel
 */
export async function cancelContactChangeByToken(
  client: SupabaseClient,
  env: ContactEmailEnv,
  token: unknown,
): Promise<void> {
  if (!isToken(token)) throw new HttpError(400, "This link is not valid.");
  const { data, error } = await client
    .from("charity_contact_changes")
    .update({ status: "cancelled", resolved_at: new Date().toISOString() })
    .eq("cancel_token_hash", await sha256Hex(token))
    .eq("status", "hold")
    .select(CHANGE_COLUMNS)
    .maybeSingle();
  assertOk(error, "cancel the change");
  if (!data) {
    throw new HttpError(
      409,
      "This change was already cancelled or has taken effect.",
    );
  }
  await announceCancelled(client, env, data as ContactChange);
}

/**
 * Cancel an open change from the charity portal.
 * @param client - Service-role client
 * @param env - Email settings
 * @param requester - Signed-in account
 * @param contact - Contact whose change to cancel
 * @throws HttpError when there is nothing to cancel
 */
export async function cancelOwnContactChange(
  client: SupabaseClient,
  env: ContactEmailEnv,
  requester: Requester,
  contact: unknown,
): Promise<void> {
  if (!isContactKind(contact)) throw new HttpError(400, "Unknown contact");
  const profile = await loadOwnProfile(client, requester.id);
  const { data, error } = await client
    .from("charity_contact_changes")
    .update({ status: "cancelled", resolved_at: new Date().toISOString() })
    .eq("charity_profile_id", profile.id)
    .eq("contact", contact)
    .in("status", ["pending_email_confirmation", "hold"])
    .select(CHANGE_COLUMNS)
    .maybeSingle();
  assertOk(error, "cancel the change");
  if (!data) throw new HttpError(409, "There is no open change to cancel.");
  await announceCancelled(client, env, data as ContactChange);
}

/**
 * Apply one change and tell the previous and new contacts.
 * @param client - Service-role client
 * @param env - Email settings
 * @param change - A change whose hold has ended
 * @returns What happened
 */
async function applyOne(
  client: SupabaseClient,
  env: ContactEmailEnv,
  change: ContactChange,
): Promise<AppliedContactChange> {
  // Loaded first, so the outgoing contact also hears that the change is live.
  const profile = await loadProfile(client, "id", change.charity_profile_id);
  const { data, error } = await client.rpc("apply_charity_contact_change", {
    p_change_id: change.id,
  });
  assertOk(error, "apply the change");
  if (data === "applied" && profile) {
    const recipients = currentContacts(profile);
    const isKnown = recipients.some((email) =>
      isSameEmail(email, change.new_email),
    );
    try {
      await sendContactChangeApplied(
        env,
        isKnown ? recipients : [...recipients, change.new_email],
        emailDetails(profile, change),
      );
    } catch (sendError) {
      console.error("Contact change completed email failed:", sendError);
    }
  }
  return { changeId: change.id, outcome: String(data) };
}

/**
 * Apply every contact change whose hold has ended.
 * @param client - Service-role client
 * @param env - Email settings
 * @returns One result per change
 */
export async function applyDueContactChanges(
  client: SupabaseClient,
  env: ContactEmailEnv,
): Promise<AppliedContactChange[]> {
  const { data, error } = await client
    .from("charity_contact_changes")
    .select(CHANGE_COLUMNS)
    .eq("status", "hold")
    .lte("effective_at", new Date().toISOString());
  if (error) {
    console.error("Could not load due contact changes:", error);
    return [];
  }

  const results: AppliedContactChange[] = [];
  for (const change of (data ?? []) as ContactChange[]) {
    try {
      results.push(await applyOne(client, env, change));
    } catch (applyError) {
      console.error(`Contact change ${change.id} failed:`, applyError);
      results.push({ changeId: change.id, outcome: "failed" });
    }
  }
  return results;
}
