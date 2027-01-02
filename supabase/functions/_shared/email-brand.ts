/**
 * Shared Give Protocol email design, matching the Foundation letterhead.
 * Every email sent through Resend uses this layout.
 *
 * The logo is a hosted PNG. Gmail removes images inlined as data URIs, so an
 * inlined logo never shows there. The name next to it is live text, so the
 * header still names the Foundation when a reader's email app blocks images.
 * @module _shared/email-brand
 */

const SITE_URL = "https://giveprotocol.io";
const LOGO_URL = `${SITE_URL}/email/give-protocol-logo.png`;

/** Button and link color. White text on it passes WCAG AA contrast. */
export const BRAND_BUTTON_COLOR = "#047857";

const SERIF = "Georgia,'Times New Roman',serif";

/** Parts of an email. All values are inserted as HTML, so escape them first. */
export interface EmailLayout {
  title: string;
  body: string;
  /** BCP 47 language tag. English when left out. */
  lang?: string;
  /** Text direction. Left to right when left out. */
  dir?: string;
}

/**
 * Letterhead: green bar, logo, name and website
 * @param dir - Text direction
 * @returns Table rows
 */
function letterhead(dir: string): string {
  const farSide = dir === "rtl" ? "left" : "right";
  return `<tr><td height="8" bgcolor="#059669" style="height:8px;line-height:8px;font-size:0;background-color:#059669;background-image:linear-gradient(90deg,#059669,#0891b2);border-radius:8px 8px 0 0;">&nbsp;</td></tr>
      <tr><td style="padding:24px 32px 20px;border-bottom:1px solid #e5e7eb;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="48" valign="middle"><img src="${LOGO_URL}" width="48" height="48" alt="" style="display:block;border:0;"></td>
          <td valign="middle" style="padding:0 12px;">
            <span style="display:block;font-family:${SERIF};font-size:22px;line-height:26px;color:#064e3b;">Give Protocol</span>
            <span style="display:block;font-family:Arial,sans-serif;font-size:12px;line-height:16px;font-weight:bold;color:#0f766e;">Foundation</span>
          </td>
          <td valign="middle" align="${farSide}" style="font-family:Arial,sans-serif;font-size:13px;"><a href="${SITE_URL}" style="color:${BRAND_BUTTON_COLOR};text-decoration:none;">giveprotocol.io</a></td>
        </tr></table>
      </td></tr>`;
}

/**
 * Put an email's content on the Give Protocol letterhead
 * @param layout - Title, content and language
 * @returns Complete HTML document
 */
export function brandedEmail({
  title,
  body,
  lang = "en",
  dir = "ltr",
}: EmailLayout): string {
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    h1, h2 { font-family: ${SERIF}; font-weight: normal; color: #064e3b; line-height: 1.3; }
    h1 { font-size: 24px; margin: 0 0 16px; }
    h2 { font-size: 20px; margin: 0 0 16px; }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f3f6f5;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f6f5"><tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" dir="${dir}" style="max-width:600px;background-color:#ffffff;border-radius:8px;">
      ${letterhead(dir)}
      <tr><td style="padding:28px 32px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#374151;">
${body}
      </td></tr>
      <tr><td align="center" style="padding:16px 32px 24px;border-top:1px solid #e5e7eb;font-family:Arial,sans-serif;font-size:12px;line-height:18px;color:#6b7280;">
        Give Protocol Foundation &middot; <a href="${SITE_URL}" style="color:${BRAND_BUTTON_COLOR};">giveprotocol.io</a>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`;
}
