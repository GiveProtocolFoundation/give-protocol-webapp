/**
 * Emails about changes to a charity's authorized representative or second
 * contact.
 * @module _shared/charity-contact-emails
 */

import type { ContactKind } from "./charity-contact-change.ts";
import { BRAND_BUTTON_COLOR } from "./email-brand.ts";
import {
  defaultFrom,
  emailShell,
  escapeHtml,
  sendViaResend,
} from "./wallet-designation-cooldown-emails.ts";
import { buildNoticeRecipients } from "./wallet-designation-recipients.ts";

/** Settings every email needs. */
export interface ContactEmailEnv {
  resendApiKey: string;
  resendFromEmail?: string;
  publicAppUrl: string;
}

/** The change an email is about. */
export interface ContactEmailDetails {
  charityName: string;
  contact: ContactKind;
  newName: string;
  newEmail: string;
}

const CONTACT_LABELS: Record<ContactKind, string> = {
  authorized_representative: "authorized representative",
  second_contact: "second contact",
};

/**
 * Two-column table describing the requested contact.
 * @param details - The change
 * @returns HTML
 */
function newContactTable(details: ContactEmailDetails): string {
  return `<table style="width:100%;border-collapse:collapse;margin:16px 0;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;">
      <tr><td style="padding:8px 12px;color:#6b7280;font-size:13px;">New ${CONTACT_LABELS[details.contact]}</td>
          <td style="padding:8px 12px;font-size:13px;">${escapeHtml(details.newName)}</td></tr>
      <tr><td style="padding:8px 12px;color:#6b7280;font-size:13px;">Email</td>
          <td style="padding:8px 12px;font-size:13px;word-break:break-all;">${escapeHtml(details.newEmail)}</td></tr>
    </table>`;
}

/**
 * Centered call-to-action button.
 * @param url - Target
 * @param label - Button text
 * @param color - Background color
 * @returns HTML
 */
function button(url: string, label: string, color: string): string {
  return `<p style="text-align:center;margin:24px 0;">
      <a href="${url}" style="background:${color};color:white;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;font-weight:600;">${label}</a>
    </p>`;
}

/**
 * Build a link to one of the public contact-change pages.
 * @param env - Email settings
 * @param page - Page name under /charity-portal
 * @param token - Single-use token
 * @returns Absolute URL
 */
function pageUrl(env: ContactEmailEnv, page: string, token: string): string {
  return `${env.publicAppUrl.replace(/\/$/, "")}/charity-portal/${page}?token=${token}`;
}

/**
 * Send one contact-change email.
 * @param env - Email settings
 * @param toEmails - Recipients
 * @param title - Subject and heading, as plain text
 * @param body - HTML below the heading
 */
async function send(
  env: ContactEmailEnv,
  toEmails: string[],
  title: string,
  body: string,
): Promise<void> {
  await sendViaResend({
    resendApiKey: env.resendApiKey,
    fromEmail: defaultFrom(env.resendFromEmail),
    toEmails,
    subject: title,
    html: emailShell(
      escapeHtml(title),
      `<h2 style="color:#064e3b;margin-top:0;">${escapeHtml(title)}</h2>${body}`,
    ),
  });
}

/**
 * Tell the current contacts that a change was requested.
 * @param env - Email settings
 * @param recipients - Current contacts
 * @param details - The change
 * @param requestedByEmail - Account that asked for it
 */
export async function sendContactChangeRequested(
  env: ContactEmailEnv,
  recipients: string[],
  details: ContactEmailDetails,
  requestedByEmail: string,
): Promise<void> {
  const label = CONTACT_LABELS[details.contact];
  await send(
    env,
    recipients,
    `Change of ${label} requested for ${details.charityName}`,
    `<p>${escapeHtml(requestedByEmail)} asked to change the ${label} of
       <strong>${escapeHtml(details.charityName)}</strong>.</p>
    ${newContactTable(details)}
    <p>Nothing changes yet. Once the new contact confirms their email address,
       a <strong>72-hour hold</strong> starts and we will send you a link to
       cancel the change.</p>
    <p style="font-size:12px;color:#6b7280;"><strong>Didn't expect this?</strong>
       Email <a href="mailto:support@giveprotocol.io">support@giveprotocol.io</a>
       now. The account may be compromised.</p>`,
  );
}

/**
 * Ask the new contact to confirm their email address.
 * @param env - Email settings
 * @param details - The change
 * @param token - Confirmation token
 * @param phone - Number that will get security texts, if one was given
 */
export async function sendContactConfirmation(
  env: ContactEmailEnv,
  details: ContactEmailDetails,
  token: string,
  phone: string | null,
): Promise<void> {
  const label = CONTACT_LABELS[details.contact];
  await send(
    env,
    buildNoticeRecipients(details.newEmail),
    `Confirm you are the ${label} for ${details.charityName}`,
    `<p>Hello ${escapeHtml(details.newName)},</p>
    <p><strong>${escapeHtml(details.charityName)}</strong> named you as its
       ${label} on Give Protocol. You would receive its security notices,
       including changes to where its donations are paid.</p>
    ${
      phone === null
        ? ""
        : `<p>The number given for your text notices is ${escapeHtml(phone)}.
       You get texts only if you tick the box on the next page. Agreeing is
       optional.</p>`
    }
    ${button(pageUrl(env, "confirm-contact-change", token), "Confirm my email address", BRAND_BUTTON_COLOR)}
    <p>The change takes effect 72 hours after you confirm.</p>
    <p style="font-size:12px;color:#6b7280;">This link expires in 24 hours and can only be used once.
       If you don't know this organization, ignore this email.</p>`,
  );
}

/**
 * Tell the current contacts that the hold started, with a cancel link.
 * @param env - Email settings
 * @param recipients - Current contacts
 * @param details - The change
 * @param effectiveAt - When it takes effect
 * @param cancelToken - Cancel token
 */
export async function sendContactHoldStarted(
  env: ContactEmailEnv,
  recipients: string[],
  details: ContactEmailDetails,
  effectiveAt: Date,
  cancelToken: string,
): Promise<void> {
  const label = CONTACT_LABELS[details.contact];
  await send(
    env,
    recipients,
    `Change of ${label} scheduled for ${details.charityName}`,
    `<p>The ${label} of <strong>${escapeHtml(details.charityName)}</strong> will
       change in <strong>72 hours</strong>, on ${effectiveAt.toUTCString()},
       unless you cancel.</p>
    ${newContactTable(details)}
    ${button(pageUrl(env, "cancel-contact-change", cancelToken), "Cancel this change", "#dc2626")}
    <p style="font-size:12px;color:#6b7280;">If you didn't authorize this, cancel it and email
       <a href="mailto:support@giveprotocol.io">support@giveprotocol.io</a>.</p>`,
  );
}

/**
 * Tell the contacts that a change was cancelled.
 * @param env - Email settings
 * @param recipients - Current contacts
 * @param details - The change
 */
export async function sendContactChangeCancelled(
  env: ContactEmailEnv,
  recipients: string[],
  details: ContactEmailDetails,
): Promise<void> {
  const label = CONTACT_LABELS[details.contact];
  await send(
    env,
    recipients,
    `Change of ${label} cancelled for ${details.charityName}`,
    `<p>This change was cancelled. The current ${label} stays in place.</p>
    ${newContactTable(details)}
    <p style="font-size:12px;color:#6b7280;">If nobody at your organization cancelled it, email
       <a href="mailto:support@giveprotocol.io">support@giveprotocol.io</a>.</p>`,
  );
}

/**
 * Tell the previous and new contacts that a change took effect.
 * @param env - Email settings
 * @param recipients - Previous contacts and the new one
 * @param details - The change
 */
export async function sendContactChangeApplied(
  env: ContactEmailEnv,
  recipients: string[],
  details: ContactEmailDetails,
): Promise<void> {
  const label = CONTACT_LABELS[details.contact];
  await send(
    env,
    recipients,
    `New ${label} for ${details.charityName}`,
    `<p>The 72-hour hold ended and the ${label} of
       <strong>${escapeHtml(details.charityName)}</strong> has changed.</p>
    ${newContactTable(details)}`,
  );
}
