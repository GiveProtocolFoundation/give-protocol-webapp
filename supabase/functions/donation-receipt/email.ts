/**
 * Text of the donation receipt email
 * @module donation-receipt/email
 */

import {
  fill,
  formatAmountLocale,
  formatDateLocale,
  getEmailStrings,
  resolveLocale,
} from "../_shared/email-i18n.ts";
import { gpfBrandHeader } from "../_shared/email-brand.ts";
import { MONTHLY_STRINGS } from "../_shared/monthly-email-strings.ts";
import { ZERO_DECIMAL_CURRENCIES } from "../_shared/money.ts";

const PORTAL_URL = "https://giveprotocol.io";
const SUPPORT_EMAIL = "info@giveprotocol.io";

const LEGAL_FOOTER_HTML = `
  <hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0;">
  <p style="font-size:12px;color:#6b7280;">
    Give Protocol &middot; giveprotocol.io &middot; You're receiving this because of activity on your Give Protocol account.<br>
    Questions? Reply to this email or write to <a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>.
  </p>
`;

const LEGAL_FOOTER_TEXT = `\n---\nGive Protocol · giveprotocol.io · You're receiving this because of activity on your Give Protocol account.\nQuestions? Reply to this email or write to ${SUPPORT_EMAIL}.`;

/** Validated request body */
export interface DonationReceiptRequest {
  donorEmail: string;
  donorName: string | null;
  /** Legal recipient of the gift */
  charityName: string | null;
  charityEin?: string | null;
  /** ISO 3166-1 alpha-2 country code of the charity. Gates 501(c)(3) language. */
  charityCountryCode?: string | null;
  /** Country name for non-US generic tax paragraph. */
  charityCountry?: string | null;
  causeName?: string | null;
  /**
   * Charity the donor recommended when the recipient is Give Protocol
   * Foundation, which then grants the money to it.
   */
  recommendedCharity?: string | null;
  /** Portfolio fund the donor chose, when the recipient is the Foundation */
  fundName?: string | null;
  amountCents: number;
  currency: string;
  transactionId: string;
  paymentMethod: string;
  donationDate: string; // ISO 8601
  /** PayPal: donor's PayPal email. Present for PayPal receipts. */
  paypalEmail?: string | null;
  /** Who processed the payment. PayPal when left out. */
  processor?: string | null;
  /** URL for the donor to view this donation in their account. */
  donationDetailUrl?: string | null;
  /** Monthly gifts: date of the next payment, ISO 8601 */
  nextChargeAt?: string | null;
  /** Monthly gifts: signed link to cancel */
  cancelUrl?: string | null;
  /** BCP 47 locale of the donor. Defaults to "en". */
  locale?: string | null;
}

/** Escape HTML special characters to prevent XSS in email bodies */
function escapeHtml(text: string): string {
  return text.replace(/[<>]/g, (char) => (char === "<" ? "&lt;" : "&gt;"));
}

/** Format cents as a localised currency string e.g. "$50.00" */
function formatAmount(cents: number, currency: string, locale = "en"): string {
  return formatAmountLocale(
    cents,
    currency,
    resolveLocale(locale),
    ZERO_DECIMAL_CURRENCIES,
  );
}

/** Format an ISO date string as a human-readable date */
function formatDate(isoDate: string, locale = "en"): string {
  return formatDateLocale(isoDate, resolveLocale(locale));
}

/** Wrap content in the shared Give Protocol email shell */
function wrapHtml(title: string, bodyHtml: string, locale?: string): string {
  const t = getEmailStrings(resolveLocale(locale));
  return `<!DOCTYPE html>
<html lang="${t.lang}" dir="${t.dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#333;">
  ${gpfBrandHeader()}
  <div style="border:1px solid #e5e7eb;border-top:none;padding:24px;border-radius:0 0 8px 8px;">
    ${bodyHtml}
    ${LEGAL_FOOTER_HTML}
  </div>
</body>
</html>`;
}

/**
 * Build the tax paragraph HTML.
 * US: verbatim English IRS Pub. 1771 text — do NOT translate.
 * Non-US: locale-aware "verified nonprofit in {{charityCountry}}" text.
 */
function buildTaxParagraphHtml(
  charityLegalName: string,
  isUS: boolean,
  charityCountry: string,
  locale?: string,
): string {
  if (isUS) {
    return `<div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:16px;margin:16px 0;">
      <p style="margin:0;font-size:13px;color:#166534;">
        <strong>${charityLegalName}</strong> is a registered 501(c)(3) tax-exempt organization in the United States. No goods or services were provided in exchange for this contribution. Your donation may be tax-deductible to the fullest extent permitted by law. Please consult your tax advisor. Retain this receipt for your records.
      </p>
    </div>`;
  }
  const t = getEmailStrings(resolveLocale(locale));
  const note = escapeHtml(
    fill(t.donationReceipt.nonUsTaxNote, {
      charityName: charityLegalName,
      charityCountry,
    }),
  );
  return `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:16px;margin:16px 0;">
    <p style="margin:0;font-size:13px;color:#374151;">${note}</p>
  </div>`;
}

function buildTaxParagraphText(
  charityLegalName: string,
  isUS: boolean,
  charityCountry: string,
  locale?: string,
): string {
  if (isUS) {
    return `${charityLegalName} is a registered 501(c)(3) tax-exempt organization in the United States. No goods or services were provided in exchange for this contribution. Your donation may be tax-deductible to the fullest extent permitted by law. Please consult your tax advisor. Retain this receipt for your records.`;
  }
  const t = getEmailStrings(resolveLocale(locale));
  return fill(t.donationReceipt.nonUsTaxNote, {
    charityName: charityLegalName,
    charityCountry,
  });
}

/**
 * Tax text of a gift to Give Protocol Foundation. English in every language,
 * like the other US tax text.
 * @param foundationName - Legal name
 * @param ein - Its EIN
 * @returns Text of the paragraph
 */
function foundationTaxText(foundationName: string, ein?: string | null) {
  const nameAndEin = ein ? `${foundationName} (EIN ${ein})` : foundationName;
  return `This contribution is an irrevocable charitable donation made to ${nameAndEin}, a 501(c)(3) tax-exempt organization. ${foundationName} has exclusive legal control over the contributed assets and exercises full variance and discretion in distributing them in accordance with our grant delivery policies. In accordance with IRS regulations, no goods or services were provided in exchange for this donation.`;
}

/**
 * Say when a monthly gift is charged next and how to cancel it
 * @param req - Validated request
 * @returns HTML and text, empty for a one-time gift
 */
function buildMonthlyNote(req: DonationReceiptRequest): {
  html: string;
  text: string;
} {
  if (!req.nextChargeAt) return { html: "", text: "" };
  const strings = MONTHLY_STRINGS[resolveLocale(req.locale)];
  const next = fill(strings.receiptNext, {
    date: formatDate(req.nextChargeAt, req.locale ?? "en"),
  });
  const link = req.cancelUrl
    ? ` <a href="${escapeHtml(req.cancelUrl)}">${escapeHtml(strings.receiptCancel)}</a>`
    : "";
  return {
    html: `<p>${escapeHtml(next)}${link}</p>`,
    text: req.cancelUrl
      ? `${next}\n${strings.receiptCancel}: ${req.cancelUrl}\n\n`
      : `${next}\n\n`,
  };
}

/**
 * Build the donation receipt. A gift through Give Protocol Foundation names the
 * Foundation as the recipient and lists the donor's chosen charity or fund on
 * its own line, as other foundations that grant onward do.
 * @param req - Validated request
 * @returns Subject, HTML and text bodies
 */
export function buildReceiptEmail(req: DonationReceiptRequest): {
  html: string;
  text: string;
  subject: string;
} {
  const locale = req.locale ?? "en";
  const t = getEmailStrings(resolveLocale(locale));
  const dr = t.donationReceipt;

  const donorName = req.donorName ?? "Donor";
  const charityName = req.charityName ?? "Give Protocol";
  const formattedAmount = formatAmount(req.amountCents, req.currency, locale);
  const formattedDate = formatDate(req.donationDate, locale);
  const isUS = (req.charityCountryCode ?? "").toUpperCase() === "US";
  const charityCountry = req.charityCountry ?? "your country";
  const donationDetailUrl =
    req.donationDetailUrl ?? `${PORTAL_URL}/donor-portal`;

  const safeDonorName = escapeHtml(donorName);
  const safeCharity = escapeHtml(charityName);
  const safeAmount = escapeHtml(formattedAmount);
  const safeDate = escapeHtml(formattedDate);
  const safeTxId = escapeHtml(req.transactionId);
  const safeEin = req.charityEin ? escapeHtml(req.charityEin) : null;
  const safeDonationUrl = escapeHtml(donationDetailUrl);

  // Determine payment method description and processor label
  const paymentMethodText = req.paypalEmail
    ? `PayPal (${req.paypalEmail})`
    : req.paymentMethod;
  const paymentMethodDisplay = escapeHtml(paymentMethodText);
  const processorLabel = req.processor ?? "PayPal";

  const recommendation = req.fundName ?? req.recommendedCharity ?? null;
  const recommendationLabel = req.fundName
    ? dr.fieldFund
    : dr.fieldRecommendedCharity;
  const recipientLabel = recommendation ? dr.fieldRecipient : dr.fieldCharity;
  // "Charity Tax ID" could be read as the recommended charity's number.
  const taxIdLabel = recommendation ? "EIN" : dr.fieldTaxId;
  const openingText = recommendation
    ? fill(dr.foundationOpening, { amount: formattedAmount, recommendation })
    : fill(dr.opening, { charityName });
  const subject = fill(dr.subject, { charityName, amount: formattedAmount });

  // Receipt table rows (IRS Pub. 1771 fields)
  const einRow = safeEin
    ? `<tr style="background:#f9fafb;">
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(taxIdLabel)}</td>
        <td style="padding:10px 12px;color:#111827;">${safeEin}</td>
      </tr>`
    : "";

  const recommendationRow = recommendation
    ? `<tr>
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(recommendationLabel)}</td>
        <td style="padding:10px 12px;color:#111827;">${escapeHtml(recommendation)}</td>
      </tr>`
    : "";

  const receiptTableHtml = `
    <table style="width:100%;border-collapse:collapse;margin:0 0 16px;font-size:14px;">
      <tr style="background:#f9fafb;">
        <td style="padding:10px 12px;font-weight:600;color:#374151;width:45%;">${escapeHtml(dr.fieldDonor)}</td>
        <td style="padding:10px 12px;color:#111827;">${safeDonorName}</td>
      </tr>
      <tr>
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(recipientLabel)}</td>
        <td style="padding:10px 12px;color:#111827;">${safeCharity}</td>
      </tr>
      ${einRow}
      ${recommendationRow}
      <tr>
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(dr.fieldDate)}</td>
        <td style="padding:10px 12px;color:#111827;">${safeDate}</td>
      </tr>
      <tr style="background:#f9fafb;">
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(dr.fieldAmount)}</td>
        <td style="padding:10px 12px;color:#111827;font-size:16px;font-weight:700;">${safeAmount}</td>
      </tr>
      <tr>
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(dr.fieldPaymentMethod)}</td>
        <td style="padding:10px 12px;color:#111827;">${paymentMethodDisplay}</td>
      </tr>
      <tr style="background:#f9fafb;">
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(dr.fieldTransactionId)}</td>
        <td style="padding:10px 12px;color:#111827;font-size:12px;word-break:break-all;">${safeTxId}</td>
      </tr>
      <tr>
        <td style="padding:10px 12px;font-weight:600;color:#374151;">${escapeHtml(dr.fieldProcessor)}</td>
        <td style="padding:10px 12px;color:#111827;">${escapeHtml(processorLabel)}</td>
      </tr>
    </table>
  `;

  const taxParagraphHtml = recommendation
    ? `<div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:16px;margin:16px 0;">
      <p style="margin:0;font-size:13px;color:#166534;"><strong>Tax information:</strong> ${escapeHtml(foundationTaxText(charityName, req.charityEin))}</p>
    </div>`
    : buildTaxParagraphHtml(
        safeCharity,
        isUS,
        escapeHtml(charityCountry),
        locale,
      );
  const taxParagraphText = recommendation
    ? `Tax information: ${foundationTaxText(charityName, req.charityEin)}`
    : buildTaxParagraphText(charityName, isUS, charityCountry, locale);

  const monthlyNote = buildMonthlyNote(req);
  const greeting = escapeHtml(fill(t.greeting, { name: donorName }));
  const opening = escapeHtml(openingText);
  const ctaText = escapeHtml(dr.ctaText);

  const titleHtml = recommendation
    ? `<h1 style="color:#111827;font-size:20px;">${escapeHtml(dr.foundationTitle)}</h1>`
    : "";

  const bodyHtml = `
    ${titleHtml}
    <p>${greeting}</p>
    <p>${opening}</p>
    <h2 style="color:#111827;font-size:16px;margin-top:24px;">${escapeHtml(dr.receiptHeader)}</h2>
    ${receiptTableHtml}
    ${taxParagraphHtml}
    ${recommendation ? `<p>${escapeHtml(dr.keepReceipt)}</p>` : ""}
    ${monthlyNote.html}
    <p>
      <a href="${safeDonationUrl}" style="background:#10b981;color:white;padding:10px 20px;border-radius:6px;text-decoration:none;display:inline-block;margin-top:8px;">${ctaText}</a>
    </p>
    <p>${escapeHtml(dr.signoff)}<br>${escapeHtml(t.signoff.replace("— ", ""))}</p>
  `;

  const einLine = req.charityEin ? `\n${taxIdLabel}: ${req.charityEin}` : "";
  const recommendationLine = recommendation
    ? `\n${recommendationLabel}: ${recommendation}`
    : "";
  const titleText = recommendation ? `${dr.foundationTitle}\n\n` : "";
  const keepReceiptText = recommendation ? `${dr.keepReceipt}\n\n` : "";
  const bodyText = `${titleText}${fill(t.greeting, { name: donorName })}\n\n${openingText}\n\n${dr.receiptHeader}\n\n${dr.fieldDonor}: ${donorName}\n${recipientLabel}: ${charityName}${einLine}${recommendationLine}\n${dr.fieldDate}: ${formattedDate}\n${dr.fieldAmount}: ${formattedAmount}\n${dr.fieldPaymentMethod}: ${paymentMethodText}\n${dr.fieldTransactionId}: ${req.transactionId}\n${dr.fieldProcessor}: ${processorLabel}\n\n${taxParagraphText}\n\n${keepReceiptText}${monthlyNote.text}${dr.ctaText}: ${donationDetailUrl}\n\n${dr.signoff}\n${t.signoff}`;

  return {
    subject,
    html: wrapHtml(subject, bodyHtml, locale),
    text: `${bodyText}${LEGAL_FOOTER_TEXT}`,
  };
}
