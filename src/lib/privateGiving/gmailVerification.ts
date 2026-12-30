/**
 * Detects Gmail's auto-forwarding verification emails and extracts the
 * confirmation code or link so the donor sees it clearly instead of a blank
 * failed receipt.
 * @module lib/privateGiving/gmailVerification
 */

/** Parsed Gmail auto-forwarding verification details */
export interface GmailVerificationInfo {
  isGmailVerification: boolean;
  code: string | null;
  link: string | null;
}

const GMAIL_LINK_PATTERN =
  /https:\/\/mail(?:-settings)?\.google\.com\/mail\/[^\s"'<>)]+/i;
const GMAIL_CODE_PATTERN =
  /(?:confirmation|verification)\s*code[:\s#-]*(\d{6,10})/i;

/**
 * Check whether a decrypted email is a Gmail auto-forwarding confirmation
 * @param params - Sender, subject, and plain text body
 * @returns Detection result with extracted code and safe HTTPS link
 */
export function detectGmailVerification(params: {
  from?: string | null;
  subject?: string | null;
  text: string;
}): GmailVerificationInfo {
  const from = (params.from ?? "").toLowerCase();
  const subject = (params.subject ?? "").toLowerCase();
  const text = params.text;

  const isGmailSender = from.includes("forwarding-noreply@google.com");
  const isGmailSubject =
    subject.includes("gmail forwarding confirmation") ||
    subject.includes("confirmación de reenvío de gmail") ||
    subject.includes("bestätigung für die gmail-weiterleitung");

  if (!isGmailSender && !isGmailSubject) {
    return { isGmailVerification: false, code: null, link: null };
  }

  const linkMatch = GMAIL_LINK_PATTERN.exec(text);
  const codeMatch = GMAIL_CODE_PATTERN.exec(text);
  return {
    isGmailVerification: true,
    code: codeMatch?.[1] ?? null,
    link: linkMatch?.[0] ?? null,
  };
}
