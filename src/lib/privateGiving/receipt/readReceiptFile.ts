/**
 * Opens a receipt file in the browser and returns its text.
 *
 * The file never leaves the device and is not kept: once the donor saves or
 * closes the form, only the record they confirmed remains.
 * @module lib/privateGiving/receipt/readReceiptFile
 */

import { PrivateGivingError } from "../errors";
import { parseEmail } from "./emlParser";
import { htmlToText, tidy } from "./htmlText";
import { analyzeReceipt, type ReceiptFindings } from "./receiptExtract";

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** File types the page accepts */
export const RECEIPT_ACCEPT =
  ".pdf,.eml,.txt,.html,.htm,.png,.jpg,.jpeg,.webp,.heic,application/pdf,message/rfc822,text/plain,text/html,image/*";

/** A receipt that was read */
export interface ReadReceipt {
  kind: "pdf" | "email" | "text" | "image";
  text: string;
  findings: ReceiptFindings;
}

type PdfReader = (bytes: Uint8Array) => Promise<string>;

/**
 * Load the PDF reader only when needed
 * @param bytes - PDF contents
 * @returns The text layer
 */
const defaultPdfReader: PdfReader = async (bytes) => {
  const { extractPdfText } = await import("./pdfText");
  return extractPdfText(bytes);
};

/**
 * What kind of file this is, from its type or extension
 * @param file - Picked file
 * @returns The kind, or null when it is not supported
 */
function kindOf(file: File): ReadReceipt["kind"] | null {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (type === "message/rfc822" || name.endsWith(".eml")) return "email";
  if (type.startsWith("image/") || /\.(png|jpe?g|webp|heic)$/.test(name))
    return "image";
  if (type.startsWith("text/") || /\.(txt|html?)$/.test(name)) return "text";
  return null;
}

/**
 * Read a PDF, treating a broken or scanned file as having no text
 * @param bytes - PDF contents
 * @param readPdf - PDF reader
 * @returns The text, possibly empty
 */
async function safePdfText(
  bytes: Uint8Array,
  readPdf: PdfReader,
): Promise<string> {
  try {
    return await readPdf(bytes);
  } catch {
    return "";
  }
}

/**
 * Read a receipt file
 * @param file - File the donor picked
 * @param readPdf - PDF reader, replaced in tests
 * @returns Its text and what was found in it
 * @throws PrivateGivingError file_too_large or file_unreadable
 */
export async function readReceiptFile(
  file: File,
  readPdf: PdfReader = defaultPdfReader,
): Promise<ReadReceipt> {
  if (file.size > MAX_RECEIPT_BYTES)
    throw new PrivateGivingError("file_too_large");
  const kind = kindOf(file);
  if (!kind) throw new PrivateGivingError("file_unreadable");

  // Photos are not read: there is no text recognition, and the photo stays on
  // the device. The donor types the details.
  if (kind === "image") {
    return { kind, text: "", findings: analyzeReceipt("") };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === "pdf") {
    const text = tidy(await safePdfText(bytes, readPdf));
    return { kind, text, findings: analyzeReceipt(text) };
  }
  if (kind === "email") {
    const email = parseEmail(bytes);
    const body = email.text.trim() ? tidy(email.text) : htmlToText(email.html);
    const attachments: string[] = [];
    for (const pdf of email.pdfs) {
      const pdfText = tidy(await safePdfText(pdf, readPdf));
      if (pdfText) attachments.push(pdfText);
    }
    const text = [body, ...attachments].filter(Boolean).join("\n\n");
    return {
      kind,
      text,
      findings: analyzeReceipt(text, {
        from: email.from,
        date: email.date,
        subject: email.subject,
      }),
    };
  }
  const raw = new TextDecoder("utf-8").decode(bytes);
  const isHtml =
    /\.html?$/i.test(file.name) ||
    file.type === "text/html" ||
    /^\s*<(!doctype|html)/i.test(raw);
  const text = isHtml ? htmlToText(raw) : tidy(raw);
  return { kind, text, findings: analyzeReceipt(text) };
}
