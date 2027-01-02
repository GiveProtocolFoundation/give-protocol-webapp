/**
 * Text messages that go with the security emails about payout wallets and
 * contacts (PPA section 4.3). They reach the authorized representative and the
 * second contact when a phone number was given with consent to texts.
 *
 * Off until TWILIO_ACCOUNT_SID, TWILIO_FROM_NUMBER and a credential are set.
 * The credential is an API key (TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET),
 * which can be revoked on its own, or else TWILIO_AUTH_TOKEN. A text never carries a link that confirms or cancels anything, and a
 * failed text never stops the change: the email is the notice that counts.
 * @module _shared/security-texts
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** What a text is about. */
export type SecurityTextEvent =
  | "wallet_requested"
  | "wallet_hold_started"
  | "wallet_change_hold_started"
  | "contact_requested"
  | "contact_hold_started";

const SEND_TIMEOUT_MS = 8_000;
const MAX_NAME_LENGTH = 60;

const EVENT_TEXT: Record<SecurityTextEvent, string> = {
  wallet_requested:
    "a new payout wallet was requested. Didn't expect this? Email support@giveprotocol.io now.",
  wallet_hold_started:
    "a new payout wallet takes effect in 72 hours. To cancel, use the link we emailed you or sign in to giveprotocol.io.",
  wallet_change_hold_started:
    "your payout wallet changes in 10 days. To cancel, use the link we emailed you or sign in to giveprotocol.io.",
  contact_requested:
    "a change of security contact was requested. Didn't expect this? Email support@giveprotocol.io now.",
  contact_hold_started:
    "a security contact changes in 72 hours. To cancel, use the link we emailed you or sign in to giveprotocol.io.",
};

interface TwilioSettings {
  accountSid: string;
  username: string;
  password: string;
  fromNumber: string;
}

/**
 * Read the provider settings.
 * @returns The settings, or null while texting is off
 */
function readSettings(): TwilioSettings | null {
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const keySid = Deno.env.get("TWILIO_API_KEY_SID");
  const keySecret = Deno.env.get("TWILIO_API_KEY_SECRET");
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
  const fromNumber = Deno.env.get("TWILIO_FROM_NUMBER");
  const hasKey = Boolean(keySid && keySecret);
  const username = hasKey ? keySid : accountSid;
  const password = hasKey ? keySecret : authToken;
  if (!accountSid || !username || !password || !fromNumber) return null;
  return { accountSid, username, password, fromNumber };
}

/**
 * Turn a phone number as typed into international format. A number without a
 * country code is read as a US or Canadian one.
 * @param raw - Number on file
 * @returns The number, such as +12025550123, or null when it can't be dialed
 */
export function toDialable(raw: string | null): string | null {
  const text = (raw ?? "").trim();
  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) {
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  const national =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(national) ? `+1${national}` : null;
}

/**
 * Send one text through Twilio.
 * @param settings - Provider settings
 * @param to - Recipient in international format
 * @param body - Message
 */
async function sendText(
  settings: TwilioSettings,
  to: string,
  body: string,
): Promise<void> {
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${settings.accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${settings.username}:${settings.password}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        To: to,
        From: settings.fromNumber,
        Body: body,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    },
  );
  if (!response.ok) {
    // Twilio's error text can repeat the phone number, so only log the status.
    await response.body?.cancel();
    throw new Error(`Twilio answered ${response.status}`);
  }
}

/**
 * Text the charity's current contacts about a pending change. Never throws.
 * @param client - Service-role client
 * @param charityProfileId - Charity profile
 * @param event - What happened
 */
export async function textCurrentContacts(
  client: SupabaseClient,
  charityProfileId: string,
  event: SecurityTextEvent,
): Promise<void> {
  const settings = readSettings();
  if (!settings) return;
  try {
    const { data, error } = await client
      .from("charity_profiles")
      .select(
        "name, authorized_signer_phone, authorized_signer_text_consent_at, second_contact_phone",
      )
      .eq("id", charityProfileId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    const profile = data as {
      name: string;
      authorized_signer_phone: string | null;
      authorized_signer_text_consent_at: string | null;
      second_contact_phone: string | null;
    };
    const recipients = new Set(
      [
        profile.authorized_signer_text_consent_at
          ? profile.authorized_signer_phone
          : null,
        profile.second_contact_phone,
      ]
        .map(toDialable)
        .filter((phone): phone is string => phone !== null),
    );
    const body = `Give Protocol security notice for ${profile.name.slice(0, MAX_NAME_LENGTH)}: ${EVENT_TEXT[event]} Reply STOP to end texts.`;
    const results = await Promise.allSettled(
      [...recipients].map((phone) => sendText(settings, phone, body)),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        console.error("Security text failed:", result.reason);
      }
    }
  } catch (sendError) {
    console.error("Security texts failed:", sendError);
  }
}
