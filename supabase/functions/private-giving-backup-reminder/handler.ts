/**
 * Sends backup reminders for private giving records.
 * @module private-giving-backup-reminder/handler
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getEmailStrings, resolveLocale } from "../_shared/email-i18n.ts";
import { REMINDER_STRINGS } from "./strings.ts";

const WALLET_EMAIL_DOMAIN = "@wallet.giveprotocol.io";
const PAGE_URL = "https://giveprotocol.io/give-dashboard/private-records";

/** A reminder to send */
export interface ReminderEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Outcome of a run. Counts only; no addresses. */
export interface ReminderRun {
  candidates: number;
  sent: number;
  skippedNoEmail: number;
  failed: number;
}

interface Candidate {
  user_id: string;
  locale: string | null;
  kind: "first" | "yearly";
}

/**
 * Escape text for HTML
 * @param text - Text
 * @returns Escaped text
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Build the email. It names no record, amount, charity or count.
 * @param to - Address
 * @param locale - Donor's language
 * @param kind - First or yearly reminder
 * @param brandHeader - Brand header HTML
 * @returns The email
 */
export function buildReminderEmail(
  to: string,
  locale: string | null,
  kind: "first" | "yearly",
  brandHeader = "",
): ReminderEmail {
  const resolved = resolveLocale(locale);
  const s = REMINDER_STRINGS[resolved];
  const { lang, dir } = getEmailStrings(resolved);
  const body = kind === "first" ? s.bodyFirst : s.bodyYearly;
  const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(s.subject)}</title></head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#333;">
  ${brandHeader}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
    <h1 style="font-size:20px;margin:0 0 16px;">${escapeHtml(s.heading)}</h1>
    <p>${escapeHtml(body)}</p>
    <p>${escapeHtml(s.why)}</p>
    <p style="margin:24px 0;"><a href="${PAGE_URL}" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;">${escapeHtml(s.button)}</a></p>
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
    <p style="font-size:12px;color:#6b7280;">${escapeHtml(s.footer)}</p>
  </div>
</body>
</html>`;
  const text = `${s.heading}\n\n${body}\n\n${s.why}\n\n${s.button}: ${PAGE_URL}\n\n---\n${s.footer}`;
  return { to, subject: s.subject, html, text };
}

/**
 * Send the reminders that are due
 * @param supabase - Service-role client
 * @param send - Sends one email; throws on failure
 * @param brandHeader - Brand header HTML
 * @returns Counts of what happened
 */
export async function runReminders(
  supabase: SupabaseClient,
  send: (email: ReminderEmail) => Promise<void>,
  brandHeader = "",
): Promise<ReminderRun> {
  const { data, error } = await supabase.rpc("private_giving_reminder_candidates", {
    p_limit: 500,
  });
  if (error) throw new Error(`Could not read candidates: ${error.message}`);
  const candidates = (data ?? []) as Candidate[];
  const run: ReminderRun = {
    candidates: candidates.length,
    sent: 0,
    skippedNoEmail: 0,
    failed: 0,
  };

  for (const candidate of candidates) {
    const { data: userData } = await supabase.auth.admin.getUserById(candidate.user_id);
    const user = userData?.user;
    const email = user?.email ?? "";
    const hasInbox =
      email !== "" && !email.endsWith(WALLET_EMAIL_DOMAIN) && Boolean(user?.email_confirmed_at);
    if (hasInbox) {
      try {
        await send(buildReminderEmail(email, candidate.locale, candidate.kind, brandHeader));
        run.sent += 1;
      } catch {
        // Not marked, so the next daily run tries again
        run.failed += 1;
        continue;
      }
    } else {
      // Wallet-only accounts get the in-app banner only
      run.skippedNoEmail += 1;
    }
    const { error: markError } = await supabase
      .from("donor_vaults")
      .update({ backup_reminder_sent_at: new Date().toISOString() })
      .eq("user_id", candidate.user_id);
    if (markError) console.error(`Could not mark a reminder: ${markError.message}`);
  }
  return run;
}
