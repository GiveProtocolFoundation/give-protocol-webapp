/**
 * Turns HTML from an email or file into plain text without rendering it.
 *
 * DOMParser builds an inert document: scripts do not run and images, styles
 * and other remote content are not loaded.
 * @module lib/privateGiving/receipt/htmlText
 */

const BLOCK_TAGS = new Set([
  "P",
  "DIV",
  "BR",
  "TR",
  "LI",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "TABLE",
  "SECTION",
  "ARTICLE",
  "HEADER",
  "FOOTER",
  "BLOCKQUOTE",
  "PRE",
  "HR",
]);
const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "HEAD",
  "TITLE",
  "NOSCRIPT",
  "TEMPLATE",
]);

/**
 * Fallback without DOMParser: strip tags with patterns
 * @param html - HTML source
 * @returns Approximate text
 */
function stripTags(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Recursively collect visible text from a DOM subtree
 * @param node - Current DOM node
 * @param parts - Output text buffer
 */
function collectNodeText(node: Node, parts: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    parts.push(node.textContent ?? "");
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const tag = (node as Element).tagName;
  if (SKIP_TAGS.has(tag)) return;
  if (tag === "TD" || tag === "TH") parts.push(" ");
  node.childNodes.forEach((child) => {
    collectNodeText(child, parts);
  });
  if (BLOCK_TAGS.has(tag)) parts.push("\n");
}

/**
 * Convert HTML to text, keeping line breaks between blocks
 * @param html - HTML source
 * @returns Plain text
 */
export function htmlToText(html: string): string {
  if (typeof DOMParser === "undefined") return tidy(stripTags(html));
  const doc = new DOMParser().parseFromString(html, "text/html");
  const parts: string[] = [];
  collectNodeText(doc.body ?? doc.documentElement, parts);
  return tidy(parts.join(""));
}

/**
 * Collapse spaces and blank lines
 * @param text - Raw text
 * @returns Tidied text
 */
export function tidy(text: string): string {
  return text
    .replace(/\u00a0/gu, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\r?\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
