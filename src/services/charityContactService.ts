/**
 * Client-side service for a charity's two security contacts: the authorized
 * representative and the second contact. Changes go through the
 * charity-contact-change edge function, which holds them for 72 hours.
 */

import { supabase } from "@/lib/supabase";
import { functionErrorMessage } from "./walletDesignationService";
import { Logger } from "@/utils/logger";

export type ContactKind = "authorized_representative" | "second_contact";

/** A contact on file, with the change that is open for it, if any. */
export interface CharityContact {
  contact: ContactKind;
  name: string | null;
  email: string | null;
  phone: string | null;
  change_status: "pending_email_confirmation" | "hold" | null;
  new_name: string | null;
  new_email: string | null;
  effective_at: string | null;
}

export interface NewContact {
  contact: ContactKind;
  name: string;
  email: string;
  phone?: string;
}

/** Outcome of a request; `effectiveAt` is set once a hold has started. */
export type ContactChangeOutcome =
  { ok: true; effectiveAt?: string } | { ok: false; error: string };

const REQUEST_FAILED = "Request failed";

/**
 * Load both contacts of the signed-in charity.
 * @returns The contacts, or null when they could not be loaded
 */
export async function fetchCharityContacts(): Promise<CharityContact[] | null> {
  const { data, error } = await supabase.rpc("get_my_charity_contacts");
  if (error) {
    Logger.error("get_my_charity_contacts failed", { error });
    return null;
  }
  return (data ?? []) as CharityContact[];
}

/**
 * Call the charity-contact-change edge function.
 * @param body - Request body
 * @returns The outcome
 */
async function invokeContactChange(
  body: Record<string, unknown>,
): Promise<ContactChangeOutcome> {
  try {
    const { data, error } = await supabase.functions.invoke(
      "charity-contact-change",
      { body },
    );
    if (error) {
      Logger.error("charity-contact-change failed", { error });
      return {
        ok: false,
        error: await functionErrorMessage(error, REQUEST_FAILED),
      };
    }
    const resp = data as { effectiveAt?: string } | null;
    return { ok: true, effectiveAt: resp?.effectiveAt };
  } catch (err) {
    Logger.error("charity-contact-change threw", { error: err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : REQUEST_FAILED,
    };
  }
}

/**
 * Ask to replace a contact.
 * @param next - The new contact
 * @returns The outcome
 */
export function requestContactChange(
  next: NewContact,
): Promise<ContactChangeOutcome> {
  return invokeContactChange({ action: "request", ...next });
}

/**
 * Cancel the open change of a contact from the charity portal.
 * @param contact - The contact
 * @returns The outcome
 */
export function cancelContactChange(
  contact: ContactKind,
): Promise<ContactChangeOutcome> {
  return invokeContactChange({ action: "cancel", contact });
}

/**
 * Use a link from an email about a contact change.
 * @param action - What the link does
 * @param token - Token from the link
 * @param textConsent - The new contact ticked the box agreeing to texts
 * @returns The outcome
 */
export function openContactChangeLink(
  action: "confirm" | "cancel",
  token: string,
  textConsent?: boolean,
): Promise<ContactChangeOutcome> {
  return invokeContactChange({ action, token, textConsent });
}
