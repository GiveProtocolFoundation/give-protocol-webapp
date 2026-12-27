/**
 * Minimal reader for saved emails (.eml, RFC 5322 with MIME parts).
 *
 * Runs in the browser only; the email never leaves the device. It extracts the
 * text, the From/Date/Subject headers and any PDF attachments, and ignores
 * everything else. It never renders HTML and never loads remote content.
 * @module lib/privateGiving/receipt/emlParser
 */

/** What was read from an email */
export interface ParsedEmail {
  from: string | null;
  date: string | null;
  subject: string | null;
  text: string;
  html: string;
  pdfs: Uint8Array[];
}

const MAX_DEPTH = 6;
const MAX_PDFS = 5;

/**
 * Turn bytes into a binary string (one char per byte)
 * @param bytes - Raw bytes
 * @returns Latin-1 string
 */
export function bytesToBinary(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

/**
 * Turn a binary string back into bytes
 * @param binary - Latin-1 string
 * @returns Raw bytes
 */
function binaryToBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++)
    bytes[i] = binary.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * Decode bytes in a named charset, falling back to UTF-8 and then Latin-1
 * @param bytes - Raw bytes
 * @param charset - Charset label from the headers
 * @returns The text
 */
function decodeCharset(bytes: Uint8Array, charset: string | null): string {
  const labels = [charset ?? "utf-8", "utf-8"];
  for (const label of labels) {
    try {
      return new TextDecoder(label.trim().toLowerCase(), {
        fatal: true,
      }).decode(bytes);
    } catch {
      // Try the next label
    }
  }
  return new TextDecoder("latin1").decode(bytes);
}

/**
 * Decode quoted-printable into bytes
 * @param input - Encoded binary string
 * @returns Raw bytes
 */
function decodeQuotedPrintable(input: string): Uint8Array {
  const joined = input.replace(/[=]\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    const char = joined[i];
    const hex = joined.slice(i + 1, i + 3);
    if (char === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else {
      out.push(joined.charCodeAt(i) & 0xff);
    }
  }
  return new Uint8Array(out);
}

/**
 * Decode base64 into bytes, ignoring line breaks and junk
 * @param input - Encoded text
 * @returns Raw bytes
 */
function decodeBase64(input: string): Uint8Array {
  const cleaned = input.replace(/[^A-Za-z0-9+/=]/g, "").replace(/[=]+$/, "");
  const padded = cleaned + "=".repeat((4 - (cleaned.length % 4)) % 4);
  try {
    return binaryToBytes(atob(padded));
  } catch {
    return new Uint8Array();
  }
}

/**
 * Decode RFC 2047 encoded words in a header, e.g. =?UTF-8?B?...?=
 * @param value - Raw header value
 * @returns Readable header value
 */
export function decodeHeaderValue(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(
      /[=]\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
      (_match, charset: string, encoding: string, text: string) => {
        const bytes =
          encoding.toUpperCase() === "B"
            ? decodeBase64(text)
            : decodeQuotedPrintable(text.replace(/_/g, " "));
        return decodeCharset(bytes, charset);
      },
    );
}

/**
 * Split a part into its headers and body
 * @param raw - Binary string of the part
 * @returns Lower-case header map (first value wins) and the body
 */
function splitPart(raw: string): {
  headers: Map<string, string>;
  body: string;
} {
  const match = /\r?\n\r?\n/.exec(raw);
  const head = match ? raw.slice(0, match.index) : raw;
  const body = match ? raw.slice(match.index + match[0].length) : "";
  const headers = new Map<string, string>();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  return { headers, body };
}

/**
 * Read a parameter from a header such as Content-Type
 * @param header - Header value
 * @param name - Parameter name
 * @returns The parameter, or null
 */
function headerParam(header: string, name: string): string | null {
  const match = new RegExp(
    `${name}\\*?=\\s*(?:"([^"]*)"|([^;\\s]+))`,
    "i",
  ).exec(header);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

/**
 * Decode a leaf part's body
 * @param headers - Part headers
 * @param body - Encoded binary body
 * @returns Raw bytes
 */
function decodeBody(headers: Map<string, string>, body: string): Uint8Array {
  const encoding = (
    headers.get("content-transfer-encoding") ?? ""
  ).toLowerCase();
  if (encoding === "base64") return decodeBase64(body);
  if (encoding === "quoted-printable") return decodeQuotedPrintable(body);
  return binaryToBytes(body);
}

/**
 * Walk the MIME tree and collect text and PDFs
 * @param raw - Binary string of the part
 * @param out - Collected results
 * @param depth - Nesting level
 */
function walk(raw: string, out: ParsedEmail, depth: number): void {
  if (depth > MAX_DEPTH) return;
  const { headers, body } = splitPart(raw);
  const type = (headers.get("content-type") ?? "text/plain").toLowerCase();
  const disposition = (headers.get("content-disposition") ?? "").toLowerCase();

  if (type.startsWith("multipart/")) {
    const boundary = headerParam(headers.get("content-type") ?? "", "boundary");
    if (!boundary) return;
    const marker = `--${boundary}`;
    const sections = body.split(marker).slice(1);
    for (const section of sections) {
      if (section.startsWith("--")) break;
      walk(section.replace(/^\r?\n/, ""), out, depth + 1);
    }
    return;
  }
  if (type.startsWith("message/rfc822")) {
    walk(binaryToString(decodeBody(headers, body)), out, depth + 1);
    return;
  }
  const filename =
    headerParam(disposition, "filename") ?? headerParam(type, "name") ?? "";
  if (type.startsWith("application/pdf") || /\.pdf$/i.test(filename)) {
    if (out.pdfs.length < MAX_PDFS) out.pdfs.push(decodeBody(headers, body));
    return;
  }
  if (disposition.startsWith("attachment")) return;
  const charset = headerParam(type, "charset");
  if (type.startsWith("text/plain")) {
    out.text += `${decodeCharset(decodeBody(headers, body), charset)}\n`;
  } else if (type.startsWith("text/html")) {
    out.html += `${decodeCharset(decodeBody(headers, body), charset)}\n`;
  }
}

/**
 * Bytes back into a binary string, for nested messages
 * @param bytes - Raw bytes
 * @returns Latin-1 string
 */
function binaryToString(bytes: Uint8Array): string {
  return bytesToBinary(bytes);
}

/**
 * Read and decode a single email header value
 * @param headers - Lower-case header map
 * @param name - Header name to read
 * @returns Decoded header text, or null when missing
 */
function readDecodedHeader(
  headers: Map<string, string>,
  name: string,
): string | null {
  const value = headers.get(name);
  if (!value) return null;
  // Header bytes may be raw UTF-8
  return decodeHeaderValue(decodeCharset(binaryToBytes(value), "utf-8"));
}

/**
 * Read a saved email
 * @param bytes - Contents of the .eml file
 * @returns Text, headers and PDF attachments
 */
export function parseEmail(bytes: Uint8Array): ParsedEmail {
  const raw = bytesToBinary(bytes);
  const { headers } = splitPart(raw);
  const out: ParsedEmail = {
    from: readDecodedHeader(headers, "from"),
    date: readDecodedHeader(headers, "date"),
    subject: readDecodedHeader(headers, "subject"),
    text: "",
    html: "",
    pdfs: [],
  };
  walk(raw, out, 0);
  return out;
}
