/**
 * Emails about a monthly gift: payment failed, gift paused, gift cancelled.
 * @module _shared/monthly-email
 */

import { gpfBrandHeader } from "./email-brand.ts";
import {
  fill,
  formatAmountLocale,
  formatDateLocale,
  getEmailStrings,
  resolveLocale,
} from "./email-i18n.ts";
import { ZERO_DECIMAL_CURRENCIES } from "./money.ts";
import { MONTHLY_STRINGS } from "./monthly-email-strings.ts";
import { createGiftLink } from "./monthly-gift-link.ts";

const FROM_ADDRESS = "Give Protocol <notifications@giveprotocol.io>";
const REPLY_TO = "info@giveprotocol.io";
const GIFTS_URL = "https://giveprotocol.io/scheduled-donations";
/** Address of accounts that only have a wallet; nobody reads it */
const WALLET_EMAIL_DOMAIN = "@wallet.giveprotocol.io";

/** The parts of a monthly gift that an email shows */
interface EmailGift {
  id: string;
  donor_id: string | null;
  donor_email: string;
  donor_name: string;
  locale: string;
  total_minor: number;
  currency: string;
}

export interface MonthlyEmail {
  kind: "retry" | "paused" | "cancelled";
  gift: EmailGift;
  /** Recipient as the donor knows it */
  recipient: string;
  /** Next attempt, for kind "retry" */
  retryAt: string | null;
  /** Whether a paused gift can start again with the same payment method */
  canResume: boolean;
}

export interface EmailText {
  subject: string;
  html: string;
  text: string;
}

/**
 * Escape text for HTML
 * @param text - Plain text
 * @returns HTML
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Write an email
 * @param email - What happened
 * @param link - Page where the donor can act, or null when there is none
 * @returns Subject, HTML and text
 */
export function buildMonthlyEmail(
  email: MonthlyEmail,
  link: string | null,
): EmailText {
  const { gift, kind } = email;
  const locale = resolveLocale(gift.locale);
  const shared = getEmailStrings(locale);
  const strings = MONTHLY_STRINGS[locale];
  const values = {
    amount: formatAmountLocale(
      gift.total_minor,
      gift.currency,
      locale,
      ZERO_DECIMAL_CURRENCIES,
    ),
    recipient: email.recipient,
    date: email.retryAt ? formatDateLocale(email.retryAt, locale) : "",
  };
  const subject = strings[`${kind}Subject`];
  const lines = [fill(shared.greeting, { name: gift.donor_name })];
  lines.push(fill(strings[`${kind}Body`], values));
  if (kind === "paused") {
    lines.push(email.canResume ? strings.pausedResume : strings.pausedNew);
  }
  const action = kind === "cancelled" ? null : link;
  const button = action
    ? `<p><a href="${escapeHtml(action)}" style="background:#10b981;color:white;padding:10px 20px;border-radius:6px;text-decoration:none;display:inline-block;">${escapeHtml(strings.manage)}</a></p>`
    : "";
  const paragraphs = lines
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("\n    ");

  return {
    subject,
    html: `<!DOCTYPE html>
<html lang="${shared.lang}" dir="${shared.dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#333;">
  ${gpfBrandHeader()}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
    ${paragraphs}
    ${button}
    <p>${escapeHtml(shared.signoff)}</p>
  </div>
</body>
</html>`,
    text: [
      ...lines,
      ...(action ? [`${strings.manage}: ${action}`] : []),
      shared.signoff,
    ].join("\n\n"),
  };
}

/**
 * Send an email about a monthly gift. A failure is only logged, because the
 * gift itself is already up to date.
 * @param email - What happened
 */
export async function sendMonthlyEmail(email: MonthlyEmail): Promise<void> {
  const { gift, kind } = email;
  const to = gift.donor_email;
  // An erased donor has no address left.
  if (!to.includes("@") || to.endsWith(WALLET_EMAIL_DOMAIN)) return;
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    console.warn(`RESEND_API_KEY not configured, "${kind}" email not sent`);
    return;
  }
  try {
    const link =
      (await createGiftLink(
        Deno.env.get("SUBSCRIPTION_LINK_SECRET"),
        gift.id,
        "manage",
      )) ?? (gift.donor_id ? GIFTS_URL : null);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: FROM_ADDRESS,
        reply_to: REPLY_TO,
        to: [to],
        ...buildMonthlyEmail(email, link),
      }),
    });
    if (!response.ok) {
      console.error(`Resend answered ${response.status} for "${kind}" email`);
    }
  } catch (error) {
    console.error(`"${kind}" email for gift ${gift.id} failed:`, error);
  }
}
