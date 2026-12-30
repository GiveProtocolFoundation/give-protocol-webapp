/**
 * The letter that tells a charity its payout wallet is about to change. It is
 * printed and mailed by Lob to the Address of Record: the address in the
 * charity's IRS filing, never one typed into the account.
 *
 * Off until LOB_API_KEY and LOB_FROM_ADDRESS_ID are set. The letter carries no
 * link that confirms or cancels anything, and a failed letter never stops the
 * change.
 * @module _shared/wallet-change-letter
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** What happened to the letter. */
export type LetterOutcome = "off" | "sent" | "no_address" | "failed";

export interface WalletChangeLetter {
  charityProfileId: string;
  charityName: string;
  currentWalletAddress: string;
  newWalletAddress: string;
  startedAt: Date;
  effectiveAt: Date;
}

const SEND_TIMEOUT_MS = 8_000;
// Lob's limits for a US address.
const MAX_COMPANY_LENGTH = 40;
const MAX_LINE_LENGTH = 64;

interface MailingAddress {
  street: string;
  city: string;
  state: string;
  zip: string;
}

/**
 * Escape text for the letter's HTML.
 * @param text - Raw text
 * @returns Safe text
 */
function escapeHtml(text: string): string {
  return text.replace(
    /[<>&]/g,
    (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char] ?? char,
  );
}

/**
 * Format a date as it reads in a letter.
 * @param date - Moment
 * @returns Such as January 9, 2027
 */
function letterDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    dateStyle: "long",
    timeZone: "America/New_York",
  });
}

/**
 * The letter itself. The top is left blank for the address window.
 * @param letter - The pending change
 * @returns HTML for Lob
 */
export function letterHtml(letter: WalletChangeLetter): string {
  const name = escapeHtml(letter.charityName);
  return `<html><body style="margin:0;padding:3.5in 0.75in 0.5in;font-family:Arial,sans-serif;font-size:11pt;line-height:1.45;">
<p>${letterDate(letter.startedAt)}</p>
<p><strong>The wallet that receives donations to ${name} is about to change.</strong></p>
<p>Someone signed in to your Give Protocol account asked for this change. It takes effect on <strong>${letterDate(letter.effectiveAt)}</strong>.</p>
<p>Current wallet: <span style="font-family:monospace;">${escapeHtml(letter.currentWalletAddress)}</span><br>
New wallet: <span style="font-family:monospace;">${escapeHtml(letter.newWalletAddress)}</span></p>
<p>If your organization did not ask for this, cancel it before that date: sign in at giveprotocol.io and open the charity portal, or email support@giveprotocol.io. If you did ask for it, you do not need to do anything.</p>
<p>We send this to the address in your IRS filing. We will never ask you by letter for a password, a recovery phrase or a payment.</p>
<p>Give Protocol</p>
</body></html>`;
}

/**
 * The charity's mailing address from IRS records.
 * @param client - Service-role client
 * @param charityProfileId - Charity profile
 * @returns The address, or null when the records hold no complete US address
 */
async function addressOfRecord(
  client: SupabaseClient,
  charityProfileId: string,
): Promise<MailingAddress | null> {
  const profile = await client
    .from("charity_profiles")
    .select("ein")
    .eq("id", charityProfileId)
    .maybeSingle();
  if (profile.error) throw new Error(profile.error.message);
  const ein = (profile.data as { ein: string | null } | null)?.ein;
  if (!ein) return null;
  const record = await client
    .from("charity_organizations")
    .select("street, city, state, zip")
    .eq("ein", ein.replace(/-/g, ""))
    .eq("country", "US")
    .maybeSingle();
  if (record.error) throw new Error(record.error.message);
  const row = record.data as Partial<MailingAddress> | null;
  const street = row?.street?.trim();
  const city = row?.city?.trim();
  const state = row?.state?.trim();
  const zip = row?.zip?.trim();
  return street && city && state && zip ? { street, city, state, zip } : null;
}

/**
 * Mail the letter about a wallet change whose hold has started. Never throws.
 * @param client - Service-role client
 * @param letter - The pending change
 * @returns What happened
 */
export async function mailWalletChangeLetter(
  client: SupabaseClient,
  letter: WalletChangeLetter,
): Promise<LetterOutcome> {
  const apiKey = Deno.env.get("LOB_API_KEY");
  const from = Deno.env.get("LOB_FROM_ADDRESS_ID");
  if (!apiKey || !from) return "off";
  try {
    const address = await addressOfRecord(client, letter.charityProfileId);
    if (!address) return "no_address";
    const response = await fetch("https://api.lob.com/v1/letters", {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${apiKey}:`)}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `wallet-change-${letter.charityProfileId}-${letter.startedAt.getTime()}`,
      },
      body: JSON.stringify({
        description: "Payout wallet change notice",
        to: {
          company: letter.charityName.slice(0, MAX_COMPANY_LENGTH),
          address_line1: address.street.slice(0, MAX_LINE_LENGTH),
          address_city: address.city,
          address_state: address.state,
          address_zip: address.zip,
        },
        from,
        file: letterHtml(letter),
        color: false,
        mail_type: "usps_first_class",
        use_type: "operational",
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await response.body?.cancel();
    // Lob's error text can repeat the address, so only report the status.
    if (!response.ok) throw new Error(`Lob answered ${response.status}`);
    return "sent";
  } catch (sendError) {
    console.error("Wallet change letter failed:", sendError);
    return "failed";
  }
}
