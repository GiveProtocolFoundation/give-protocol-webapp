/**
 * Redacts donor-identifying details from receipt text in the browser before
 * the donor reviews and optionally sends the redacted text to the Jev helper.
 *
 * Strips donor names, email addresses, physical/billing addresses, phone
 * numbers, payment card digits, tracking links, and donor/receipt reference
 * numbers while keeping charity names, charity tax IDs, gift amounts,
 * currencies, dates, and deductibility / goods-or-services wording intact.
 * @module lib/privateGiving/receipt/receiptRedact
 */

/** Optional in-browser hints from the signed-in donor's own account */
export interface DonorRedactionHints {
  name?: string | null;
  email?: string | null;
}

/** Counts of redacted items by category */
export interface RedactionSummary {
  names: number;
  emails: number;
  addresses: number;
  phones: number;
  cards: number;
  references: number;
  urls: number;
}

/** Result of redacting receipt text in the browser */
export interface RedactedReceipt {
  redactedText: string;
  summary: RedactionSummary;
  totalRedactions: number;
}

const FORWARD_MARKER =
  /^-{2,}\s*Forwarded message\s*-{2,}$|^Begin forwarded message:?$|^-{2,}\s*Original Message\s*-{2,}$/im;

/** Patterns matching charity tax IDs and registration numbers to shield from redaction */
const CHARITY_TAX_ID_PATTERNS: readonly RegExp[] = [
  /(?<=\b(?:EIN|E\.I\.N\.|Federal Tax ID|Tax Identification Number|Tax[\s-]?ID|TIN)\b[^\d\n]{0,20})\d{2}-?\d{7}\b/gi,
  // Donor and receipt IDs can share the EIN format; require tax-ID context.
  /\b\d{9}\s*RR\s*\d{4}\b/gi,
  /(?<=\bRFC\b[:\s#-]*)[A-ZÑ&]{3,4}-?\d{6}-?[A-Z0-9]{3}\b/gi,
  /(?<=\b(?:registered charity|charity)\s*(?:registration\s*)?(?:number|no)\.?[:\s#-]*)[A-Z0-9-]{5,12}\b/gi,
];

const US_STATE_CODES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|PR";

const STREET_SUFFIXES =
  "(?:Street|St\\.?|Avenue|Ave\\.?|Road|Rd\\.?|Boulevard|Blvd\\.?|Lane|Ln\\.?|Drive|Dr\\.?|Court|Ct\\.?|Parkway|Pkwy\\.?|Terrace|Ter\\.?|Trail|Trl\\.?|Highway|Hwy\\.?|Circle|Cir\\.?|Place|Square|Sq\\.?)(?![A-Za-z])";

const DONOR_BLOCK_HEADING =
  /^\s*(?:Donor(?:\s+(?:Information|Details))?|Supporter(?:\s+(?:Information|Details))?|Billed\s+To|Bill\s+To|Billing\s+(?:Information|Details|Address)|Mailing\s+Address|Donor\s+Address|Issued\s+To|Prepared\s+For|Receipt\s+(?:Issued\s+)?To)\s*:?\s*$/i;

const NON_DONOR_BLOCK_LINE =
  /^\s*(?:Charity|Organization|Organisation|Nonprofit|Beneficiary|Recipient|Recommended|Amount|Donation|Gift|Contribution|Total|Subtotal|Fee|Tip|Tax|Deductible|Eligible|Date|Sent|Subject|From|EIN|CRA|RFC|Registered|Summary|Details|Description|Payment\s+Method|No\s+goods|Thank\s+you|-{3,})/i;

/**
 * Escape a literal string for safe use in a regular expression
 * @param literal - Raw text
 * @returns Regex-escaped string
 */
function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Temporarily replace charity tax ID spans with placeholders so redaction rules
 * never alter EINs, CRA registration numbers, UK charity numbers, or RFCs.
 * @param text - Input text
 * @returns Text with placeholders and a restore table
 */
function shieldCharityTaxIds(text: string): {
  shielded: string;
  restore: (input: string) => string;
} {
  const saved: string[] = [];
  let current = text;
  for (const pattern of CHARITY_TAX_ID_PATTERNS) {
    current = current.replace(pattern, (match) => {
      const token = `__GP_TAXID_${saved.length}__`;
      saved.push(match);
      return token;
    });
  }
  return {
    shielded: current,
    restore: (input: string) =>
      input.replace(/__GP_TAXID_(\d+)__/g, (_full, indexText) => {
        const entry = saved[Number(indexText)];
        return entry ?? _full;
      }),
  };
}

/**
 * Replace matches of a global pattern and count how many replacements occurred
 * @param text - Input text
 * @param pattern - Global regular expression
 * @param replacer - Replacement string or callback
 * @returns Updated text and match count
 */
function replaceAndCount(
  text: string,
  pattern: RegExp,
  replacer: string | ((...args: string[]) => string),
): { text: string; count: number } {
  let count = 0;
  const next =
    typeof replacer === "string"
      ? text.replace(pattern, () => {
          count += 1;
          return replacer;
        })
      : text.replace(pattern, (...args) => {
          count += 1;
          return replacer(...(args as string[]));
        });
  return { text: next, count };
}

/**
 * Redact outer forwarding headers before the innermost forwarded message block
 * @param text - Full receipt or email text
 * @returns Updated text and count of outer forwarder headers redacted
 */
function redactOuterForwardHeaders(text: string): {
  text: string;
  count: number;
} {
  let lastMarkerEnd = -1;
  let searchOffset = 0;
  for (let guard = 0; guard < 5; guard += 1) {
    const slice = text.slice(searchOffset);
    const match = FORWARD_MARKER.exec(slice);
    if (!match) break;
    lastMarkerEnd = searchOffset + match.index + match[0].length;
    searchOffset = lastMarkerEnd;
  }
  if (lastMarkerEnd < 0) return { text, count: 0 };

  const outer = text.slice(0, lastMarkerEnd);
  const inner = text.slice(lastMarkerEnd);
  const replaced = replaceAndCount(
    outer,
    /^(\s*(?:From|Sender|Reply-To)\s*:\s*)(?!\[REDACTED).+$/gim,
    (_full, prefix) => `${prefix}[REDACTED_NAME]`,
  );
  return { text: `${replaced.text}${inner}`, count: replaced.count };
}

/**
 * Redact multi-line donor / billing blocks introduced by a standalone heading
 * @param text - Receipt text
 * @returns Updated text and counts of name/address lines redacted
 */
function redactDonorBlocks(text: string): {
  text: string;
  names: number;
  addresses: number;
} {
  const lines = text.split(/\r?\n/);
  let names = 0;
  let addresses = 0;
  let blockLinesRemaining = 0;

  const updated = lines.map((line) => {
    if (DONOR_BLOCK_HEADING.test(line)) {
      blockLinesRemaining = 3;
      return line;
    }
    if (blockLinesRemaining <= 0) return line;

    const trimmed = line.trim();
    if (!trimmed || NON_DONOR_BLOCK_LINE.test(trimmed)) {
      blockLinesRemaining = 0;
      return line;
    }
    blockLinesRemaining -= 1;
    if (/^\[REDACTED_[A-Z]+\]$/.test(trimmed)) {
      return line;
    }
    if (/\d/.test(trimmed)) {
      addresses += 1;
      return "[REDACTED_ADDRESS]";
    }
    names += 1;
    return "[REDACTED_NAME]";
  });

  return { text: updated.join("\n"), names, addresses };
}

/**
 * Redact URLs and tracking links
 * @param text - Receipt text
 * @returns Updated text and URL count
 */
function redactUrls(text: string): { text: string; count: number } {
  const httpResult = replaceAndCount(
    text,
    /\bhttps?:\/\/[^\s<>)"']+/gi,
    "[REDACTED_URL]",
  );
  const wwwResult = replaceAndCount(
    httpResult.text,
    /\bwww\.[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s<>)"']*)?/gi,
    "[REDACTED_URL]",
  );
  return {
    text: wwwResult.text,
    count: httpResult.count + wwwResult.count,
  };
}

/**
 * Redact payment card digits, masked PANs, and bank account endings
 * @param text - Receipt text
 * @returns Updated text and card redaction count
 */
function redactCards(text: string): { text: string; count: number } {
  let current = text;
  let total = 0;

  const rules: Array<[RegExp, string | ((...args: string[]) => string)]> = [
    // Full 13-19 digit card numbers and 4-6-5 Amex format
    [/\b(?:\d{4}[ -]?){3}\d{1,7}\b/g, "[REDACTED_CARD]"],
    [/\b\d{4}[ -]\d{6}[ -]\d{5}\b/g, "[REDACTED_CARD]"],
    // Masked card digits such as **** **** **** 4242, •••• 1234, xxxx-9876
    [
      /(?:(?:\*{2,}|•{2,}|·{2,}|[xX]{2,}|#{2,})[\s-]*){1,3}\d{3,4}\b/gu,
      "[REDACTED_CARD]",
    ],
    // Brand or account label with "ending in 4242", "last 4: 4242", "(4242)", or "- 4242"
    [
      /\b(Visa|Mastercard|MasterCard|American Express|Amex|Discover|Diners Club|JCB|UnionPay|Maestro|Credit Card|Debit Card|Card|Bank Account|Checking|Savings|ACH)\b([^\n\d]{0,24}?)(?:ending\s+(?:in|with)\s+|last\s+4(?:\s+digits)?[:\s]+|[(*•·xX#-]+\s*)(\d{3,4})\)?/giu,
      (_full, brand) => `${brand} [REDACTED_CARD]`,
    ],
    // Direct brand followed immediately by 4 digits, e.g. "Visa 4242"
    [
      /\b(Visa|Mastercard|MasterCard|American Express|Amex|Discover)\s+\d{4}\b/gi,
      (_full, brand) => `${brand} [REDACTED_CARD]`,
    ],
    // Card expiry dates when explicitly labelled
    [
      /\b(?:Exp(?:iry|ires|iration)?(?:\s+Date)?|Valid\s+Thru)\s*[:#]?\s*\d{1,2}\s*\/\s*\d{2,4}\b/gi,
      "[REDACTED_CARD]",
    ],
  ];

  for (const [pattern, replacer] of rules) {
    const step = replaceAndCount(current, pattern, replacer);
    current = step.text;
    total += step.count;
  }
  return { text: current, count: total };
}

/**
 * Redact donor IDs, receipt numbers, transaction IDs, order numbers, and UUIDs
 * @param text - Receipt text (with charity tax IDs already shielded)
 * @returns Updated text and reference redaction count
 */
function redactReferences(text: string): { text: string; count: number } {
  let current = text;
  let total = 0;

  const rules: Array<[RegExp, string | ((...args: string[]) => string)]> = [
    //UUIDs
    [
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "[REDACTED_ID]",
    ],
    // Gateway object IDs (Stripe, PayPal, etc.)
    [
      /\b(?:ch|pi|py|in|rcpt|txn|cus|sub|pm|seti)_[A-Za-z0-9]{8,}\b/g,
      "[REDACTED_ID]",
    ],
    // Explicit "<Label> No / Number / # / ID / Code [: ] <Value>"
    [
      /\b((?:Official\s+Donation\s+)?Receipt|Confirmation|Transaction|Reference|Ref|Donation|Gift|Contribution|Order|Invoice|Payment|Charge|Donor|Supporter|Contributor|Member(?:ship)?|Customer|Account|Payer|Employee|Grant|Serial|Tracking|Authorization|Auth|Approval)\s+(?:No\.?|Number|#|ID|Code|Ref(?:erence)?)\s*[:#-]?\s*(?!\[REDACTED)([A-Z0-9][A-Z0-9/_-]{1,40})\b/gi,
      (_full, label) => `${label} ID: [REDACTED_ID]`,
    ],
    // "<Label>: <ID>" for inherently identifier-only labels (excluding amounts/dates)
    [
      /\b(Receipt|Confirmation|Transaction|Reference|Ref|Order|Invoice|Donor|Account|Serial|Tracking|Authorization)\s*[:#]\s*(?!\[REDACTED)(?!(?:US\$|CA\$|C\$|A\$|USD|CAD|AUD|EUR|GBP|\$|€|£))([A-Z0-9][A-Z0-9/_-]{3,40})\b/giu,
      (full, label, token) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(token) || /^\d+\.\d{2}$/.test(token)) {
          return full;
        }
        return `${label}: [REDACTED_ID]`;
      },
    ],
  ];

  for (const [pattern, replacer] of rules) {
    const step = replaceAndCount(current, pattern, replacer);
    current = step.text;
    total += step.count;
  }
  return { text: current, count: total };
}

/**
 * Redact phone and fax numbers without touching dates, amounts, or shielded tax IDs
 * @param text - Receipt text
 * @returns Updated text and phone redaction count
 */
function redactPhones(text: string): { text: string; count: number } {
  let current = text;
  let total = 0;

  const rules: Array<[RegExp, string | ((...args: string[]) => string)]> = [
    [
      /\b(Phone|Tel|Telephone|Mobile|Cell|Fax)\b\s*[:#.-]*\s*(?!\[REDACTED)(\+?\(?\d[\d\s().-]{5,20}\d)/gi,
      (_full, label) => `${label}: [REDACTED_PHONE]`,
    ],
    [
      /(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,4}\)[\s.-]?)?(?:\d[\s.-]?){6,13}\d\b/g,
      "[REDACTED_PHONE]",
    ],
    [/(?:\b1[\s.-]?)?\(\d{3}\)[\s.-]*\d{3}[\s.-]?\d{4}\b/g, "[REDACTED_PHONE]"],
    [/\b(?:1[\s.-])?\d{3}[\s.-]\d{3}[\s.-]\d{4}\b/g, "[REDACTED_PHONE]"],
    [
      /\b0(?:1\d{2,3}|2\d|7\d{3}|800)[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g,
      "[REDACTED_PHONE]",
    ],
  ];

  for (const [pattern, replacer] of rules) {
    const step = replaceAndCount(current, pattern, replacer);
    current = step.text;
    total += step.count;
  }
  return { text: current, count: total };
}

/**
 * Redact recipient headers, greetings, device signatures, and labelled donor name lines
 * @param text - Receipt text
 * @returns Updated text and name redaction count
 */
function redactNames(text: string): { text: string; count: number } {
  let current = text;
  let total = 0;

  const outerHeaders = redactOuterForwardHeaders(current);
  current = outerHeaders.text;
  total += outerHeaders.count;

  const rules: Array<[RegExp, string | ((...args: string[]) => string)]> = [
    // Email recipient headers always identify the donor
    [
      /^(\s*(?:To|Cc|Bcc|Delivered-To|Return-Path|X-Original-To|X-Forwarded-To)\s*:\s*)(?!\[REDACTED).+$/gim,
      (_full, prefix) => `${prefix}[REDACTED_NAME]`,
    ],
    // Mobile forwarding signatures ("Sent from my iPhone", "Sent from Jane's iPad")
    [
      /^\s*Sent from (?:my|[A-Z][\w'’-]{1,30})\s+(?:iPhone|iPad|Mac|Galaxy|Pixel|Android|mobile|device)\b.*$/gimu,
      "[REDACTED_NAME]",
    ],
    // Salutations: "Dear Jane Doe,", "Hello Maria!", "Hi Alex,"
    [
      /^(\s*(?:Dear|Hello|Hi|Greetings))\s+(?!\[REDACTED)(?!Friend\b|Donor\b|Supporter\b|Valued\b)([^\n,!:;]{1,70})([,!:;]|$)/gim,
      (_full, greeting, _person, punct) =>
        `${greeting} [REDACTED_NAME]${punct}`,
    ],
    // Inline thank-you greetings: "Thank you, Jane Doe, for..."
    [
      /\b(Thank\s+you),\s+([A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,3}),\s+(for\b)/gu,
      (_full, thanks, _person, wordFor) =>
        `${thanks}, [REDACTED_NAME], ${wordFor}`,
    ],
    [
      /\b(Thank(?:s|\s+you)\s+for\s+your\s+(?:donation|gift|support|contribution)),\s+([A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,3})([!.,]|$)/giu,
      (_full, phrase, _person, punct) => `${phrase}, [REDACTED_NAME]${punct}`,
    ],
    // Labelled donor / payer / billing / employer names
    [
      /^(\s*(?:(?:Donor|Supporter|Contributor|Customer|Payer|Cardholder|Account\s+Holder|Member|Employee)(?:\s+Name)?|Name\s+on\s+Card|Full\s+Name|First\s+Name|Last\s+Name|Billing\s+Name|Donated\s+by|Gift\s+(?:from|by)|Contribution\s+(?:from|by)|Received\s+from|Receipt\s+(?:issued\s+)?(?:to|for)|Issued\s+to|Prepared\s+for|Acknowledgement\s+to|Billed\s+to|Bill\s+to|Mail(?:ed)?\s+to|Employer(?:\s+Name)?)\s*:\s*)(?!\[REDACTED)(.+)$/gim,
      (full, prefix, value) => {
        if (
          /^\s*Receipt\s+for\s*:/i.test(prefix) &&
          /^(?:your|a|an|the|charitable|tax|donation|gift)\b/i.test(
            value.trim(),
          )
        ) {
          return full;
        }
        return `${prefix}[REDACTED_NAME]`;
      },
    ],
    // Standalone "Name: ..." (does not match "Charity Name:" or "Organization Name:")
    [
      /^(\s*Name\s*:\s*)(?!\[REDACTED)(.+)$/gim,
      (_full, prefix) => `${prefix}[REDACTED_NAME]`,
    ],
  ];

  for (const [pattern, replacer] of rules) {
    const step = replaceAndCount(current, pattern, replacer);
    current = step.text;
    total += step.count;
  }
  return { text: current, count: total };
}

/**
 * Redact street addresses, P.O. boxes, labelled address fields, and postal/ZIP codes
 * @param text - Receipt text
 * @returns Updated text and address redaction count
 */
function redactAddresses(text: string): { text: string; count: number } {
  let current = text;
  let total = 0;

  const streetRegex = new RegExp(
    `\\b\\d{1,6}\\s+(?:[NSEW]\\.\\s+)?(?:[A-Z0-9][A-Za-z0-9.'’-]*\\s+){1,4}(?:${STREET_SUFFIXES})(?:[.,]?\\s*(?:(?:Apt|Apartment|Suite|Ste|Unit|Fl|Floor|#)\\.?\\s*[A-Za-z0-9-]+))?`,
    "gi",
  );
  const usCityStateZipRegex = new RegExp(
    `(?:[A-Z][A-Za-z .'-]{1,30},\\s*)?\\b(?:${US_STATE_CODES})\\s+\\d{5}(?:-\\d{4})?\\b`,
    "g",
  );

  const rules: Array<[RegExp, string | ((...args: string[]) => string)]> = [
    [
      /^(\s*(?:(?:Donor|Billing|Mailing|Home|Postal|Street|Your)\s+Address|Address(?:\s*Line\s*[12])?|Street|City|Postal\s+Code|Postcode|Zip(?:\s+Code)?)\s*:\s*)(?!\[REDACTED)(.+)$/gim,
      (_full, prefix) => `${prefix}[REDACTED_ADDRESS]`,
    ],
    [
      /\bP\.?\s*O\.?\s*Box\s+\d+\b[A-Za-z0-9, .-]{0,30}/gi,
      "[REDACTED_ADDRESS]",
    ],
    [streetRegex, "[REDACTED_ADDRESS]"],
    [usCityStateZipRegex, "[REDACTED_ADDRESS]"],
    // Canadian postal code (A1A 1A1)
    [
      /\b[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d\b/gi,
      "[REDACTED_ADDRESS]",
    ],
    // UK postcode with space (SW1A 1AA, OX4 2JY)
    [
      /\b(?:GIR\s+0AA|[A-PR-UWYZ](?:\d{1,2}|[A-HK-Y]\d{1,2}|\d[A-HJKPSTUW]|[A-HK-Y]\d[ABEHMNPRVWXY])\s+\d[ABD-HJLNP-UW-Z]{2})\b/gi,
      "[REDACTED_ADDRESS]",
    ],
  ];

  for (const [pattern, replacer] of rules) {
    const step = replaceAndCount(current, pattern, replacer);
    current = step.text;
    total += step.count;
  }
  return { text: current, count: total };
}

/**
 * Scrub exact occurrences of the signed-in donor's own email or name when provided
 * @param text - Partially redacted text
 * @param hints - Optional in-browser donor account hints
 * @returns Updated text and additional name/email redaction counts
 */
function redactDonorHints(
  text: string,
  hints?: DonorRedactionHints,
): { text: string; names: number; emails: number } {
  let current = text;
  let names = 0;
  let emails = 0;

  const emailHint = hints?.email?.trim();
  if (emailHint && emailHint.length >= 3) {
    const step = replaceAndCount(
      current,
      new RegExp(escapeRegExp(emailHint), "gi"),
      "[REDACTED_EMAIL]",
    );
    current = step.text;
    emails += step.count;
  }

  const nameHint = hints?.name?.trim().replace(/\s+/g, " ");
  if (nameHint && nameHint.length >= 3 && !nameHint.includes("@")) {
    const parts = nameHint.split(" ");
    // Full name match (or single-token profile name of >= 4 chars not followed by org words)
    if (parts.length >= 2 || nameHint.length >= 4) {
      const pattern =
        parts.length >= 2
          ? new RegExp(
              `(?<![\\p{L}\\p{M}\\p{N}_])${parts.map(escapeRegExp).join("\\s+")}(?![\\p{L}\\p{M}\\p{N}_])`,
              "giu",
            )
          : new RegExp(
              `(?<![\\p{L}\\p{M}\\p{N}_])${escapeRegExp(nameHint)}(?![\\p{L}\\p{M}\\p{N}_])(?!\\s+(?:Kitchen|Chapel|Church|Foundation|Charity|Relief|Fund|Society|Trust|Bank|Shelter|Center|Centre|Ministry|Ministries))`,
              "giu",
            );
      const step = replaceAndCount(current, pattern, "[REDACTED_NAME]");
      current = step.text;
      names += step.count;
    }
  }

  return { text: current, names, emails };
}

/**
 * Redact donor PII from receipt text in the browser before showing the preview
 * to the donor for explicit approval.
 * @param text - Raw extracted receipt text
 * @param hints - Optional signed-in donor name/email hints kept strictly in browser
 * @returns Redacted receipt text and category counts
 */
export function redactReceiptText(
  text: string,
  hints?: DonorRedactionHints,
): RedactedReceipt {
  const { shielded, restore } = shieldCharityTaxIds(text);

  const urlStep = redactUrls(shielded);
  const emailStep = replaceAndCount(
    urlStep.text,
    /(?:mailto:)?[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    "[REDACTED_EMAIL]",
  );
  const cardStep = redactCards(emailStep.text);
  const blockStep = redactDonorBlocks(cardStep.text);
  const refStep = redactReferences(blockStep.text);
  const phoneStep = redactPhones(refStep.text);
  const nameStep = redactNames(phoneStep.text);
  const addressStep = redactAddresses(nameStep.text);
  const hintStep = redactDonorHints(addressStep.text, hints);

  const summary: RedactionSummary = {
    names: nameStep.count + blockStep.names + hintStep.names,
    emails: emailStep.count + hintStep.emails,
    addresses: addressStep.count + blockStep.addresses,
    phones: phoneStep.count,
    cards: cardStep.count,
    references: refStep.count,
    urls: urlStep.count,
  };

  const totalRedactions =
    summary.names +
    summary.emails +
    summary.addresses +
    summary.phones +
    summary.cards +
    summary.references +
    summary.urls;

  return {
    redactedText: restore(hintStep.text),
    summary,
    totalRedactions,
  };
}
