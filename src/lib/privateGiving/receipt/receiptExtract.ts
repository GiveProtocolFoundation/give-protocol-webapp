/**
 * Finds the facts of a gift in receipt text, in the browser.
 *
 * Patterns find candidate amounts, dates and EINs; simple rules pick a value
 * only when the receipt makes it clear. Anything unclear is left blank for the
 * donor, who always checks and confirms before a record is saved. Receipt text
 * is treated as untrusted: it only ever pre-fills form fields.
 * @module lib/privateGiving/receipt/receiptExtract
 */

import { emptyRecord, isIsoDate, type GiftRecordV1 } from "../recordSchema";

/** An amount found in the text */
export interface AmountCandidate {
  minor: number;
  currency: string;
  /** The line it was found on, for the donor to see */
  line: string;
}

/** A date found in the text */
export interface DateCandidate {
  iso: string;
  line: string;
}

/** A tax ID or charity registration number found in the receipt */
export interface TaxIdCandidate {
  id: string;
  country: string;
}

/** What the reader found */
export interface ReceiptFindings {
  /** False when there was too little text, e.g. a scanned PDF or a photo */
  readable: boolean;
  amounts: AmountCandidate[];
  dates: DateCandidate[];
  /** Nine-digit US EINs found */
  eins: string[];
  /** Tax IDs / registration numbers with detected country */
  taxIds: TaxIdCandidate[];
  /** Country inferred from tax ID or receipt wording (e.g. 501(c)(3)) */
  inferredCountry: string | null;
  /** Sender of the original message, under any forwarding */
  originalSender: string | null;
  /** Date of the original message, YYYY-MM-DD */
  originalDate: string | null;
  platform: string | null;
  /** Donor-advised fund or giving platform that issued the receipt */
  intermediary: string | null;
  isGiveProtocolReceipt: boolean;
  statesNoGoodsOrServices: boolean;
  mentionsGoodsOrServices: boolean;
  mentionsRecurring: boolean;
  receiptRef: string | null;
}

/** Fields of a record the reader filled in */
export type PrefilledField =
  | "charity_name"
  | "charity_country"
  | "charity_tax_id"
  | "amount_minor"
  | "deductible_amount_minor"
  | "currency"
  | "donated_at"
  | "goods_or_services_provided"
  | "is_recurring"
  | "vendor_platform"
  | "external_receipt_ref";

/** Metadata of an email, when the receipt came as one */
export interface EmailMeta {
  from?: string | null;
  date?: string | null;
  subject?: string | null;
}

const MIN_READABLE_CHARS = 40;

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
const MONTH_NAMES =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

const CURRENCY_SYMBOLS: Record<string, string> = {
  US$: "USD",
  USD: "USD",
  $: "USD",
  C$: "CAD",
  CAD: "CAD",
  CA$: "CAD",
  A$: "AUD",
  AUD: "AUD",
  "€": "EUR",
  EUR: "EUR",
  "£": "GBP",
  GBP: "GBP",
};

/** Donor-advised funds and giving platforms that issue receipts in their own name */
const INTERMEDIARIES: Array<[RegExp, string]> = [
  [/paypal giving fund/i, "PayPal Giving Fund"],
  [/fidelity charitable/i, "Fidelity Charitable"],
  [/schwab charitable|dafgiving360/i, "Schwab Charitable (DAFgiving360)"],
  [/vanguard charitable/i, "Vanguard Charitable"],
  [/national philanthropic trust/i, "National Philanthropic Trust"],
  [/american online giving foundation/i, "American Online Giving Foundation"],
  [/benevity/i, "Benevity"],
  [/network for good/i, "Network for Good"],
  [/charities aid foundation|caf america/i, "CAF America"],
];

/** Platforms that send receipts for charities */
const PLATFORMS: Array<[RegExp, string]> = [
  [/givebutter/i, "Givebutter"],
  [/classy\.org|\bclassy\b/i, "Classy"],
  [/gofundme/i, "GoFundMe"],
  [/donorbox/i, "Donorbox"],
  [/blackbaud|everydayhero/i, "Blackbaud"],
  [/bonterra|everyaction|network for good/i, "Bonterra"],
  [/every\.org/i, "Every.org"],
  [/justgiving/i, "JustGiving"],
  [/benevity/i, "Benevity"],
  [/paypal giving fund/i, "PayPal Giving Fund"],
  [/\bpaypal\b/i, "PayPal"],
  [/\bvenmo\b/i, "Venmo"],
  [/\bstripe\b/i, "Stripe"],
  [/kindful|bloomerang/i, "Bloomerang"],
  [/qgiv/i, "Qgiv"],
  [/funraise/i, "Funraise"],
  [/donately/i, "Donately"],
  [/fidelity charitable/i, "Fidelity Charitable"],
  [/daffy\b/i, "Daffy"],
];

const FORWARD_MARKERS =
  /^-{2,}\s*Forwarded message\s*-{2,}$|^Begin forwarded message:?$|^-{2,}\s*Original Message\s*-{2,}$/im;

/**
 * Split text into trimmed, non-empty lines
 * @param text - Receipt text
 * @returns Lines
 */
function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/**
 * Build an ISO date when the parts make a real date
 * @param year - Four-digit or two-digit year
 * @param month - 1 to 12
 * @param day - 1 to 31
 * @returns YYYY-MM-DD, or null
 */
function isoDate(year: number, month: number, day: number): string | null {
  const fullYear = year < 100 ? 2000 + year : year;
  const iso = `${fullYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

/**
 * Add an ISO date to the list when valid and not yet present
 * @param found - Collected ISO dates
 * @param iso - Candidate ISO date string
 */
function addUniqueIso(found: string[], iso: string | null): void {
  if (iso && !found.includes(iso)) found.push(iso);
}

/**
 * Find the dates on one line
 * @param line - A line of text
 * @returns ISO dates found
 */
export function datesInLine(line: string): string[] {
  const found: string[] = [];
  for (const match of line.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    addUniqueIso(
      found,
      isoDate(Number(match[1]), Number(match[2]), Number(match[3])),
    );
  }
  // US order first; when the first number cannot be a month, read it as a day
  for (const match of line.matchAll(
    /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g,
  )) {
    const firstPart = Number(match[1]);
    const secondPart = Number(match[2]);
    const yearPart = Number(match[3]);
    addUniqueIso(
      found,
      firstPart > 12
        ? isoDate(yearPart, secondPart, firstPart)
        : isoDate(yearPart, firstPart, secondPart),
    );
  }
  const monthFirst = new RegExp(
    `\\b(${MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`,
    "gi",
  );
  for (const match of line.matchAll(monthFirst)) {
    addUniqueIso(
      found,
      isoDate(
        Number(match[3]),
        MONTHS[match[1].toLowerCase()],
        Number(match[2]),
      ),
    );
  }
  const dayFirst = new RegExp(
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_NAMES})\\.?,?\\s+(\\d{4})\\b`,
    "gi",
  );
  for (const match of line.matchAll(dayFirst)) {
    addUniqueIso(
      found,
      isoDate(
        Number(match[3]),
        MONTHS[match[2].toLowerCase()],
        Number(match[1]),
      ),
    );
  }
  return found;
}

/**
 * Convert whole and fractional digit strings to minor currency units
 * @param whole - Whole-unit digits (may contain commas)
 * @param cents - Optional two-digit fractional part
 * @returns Integer amount in minor units
 */
function parseMinorUnits(whole: string, cents?: string): number {
  return Number(whole.replace(/,/g, "")) * 100 + Number(cents ?? "0");
}

/**
 * Find the amounts on one line
 * @param line - A line of text
 * @returns Amounts with their currency
 */
export function amountsInLine(
  line: string,
): Array<{ minor: number; currency: string }> {
  const found: Array<{ minor: number; currency: string }> = [];
  const number = "(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{2}))?";
  const before = new RegExp(
    `(US\\$|CA\\$|C\\$|A\\$|USD|CAD|AUD|EUR|GBP|\\$|€|£)\\s?${number}(?![\\d.,]*\\d)`,
    "g",
  );
  const after = new RegExp(
    `(?<![$€£\\d.,])${number}\\s?(USD|CAD|AUD|EUR|GBP)\\b`,
    "g",
  );
  for (const match of line.matchAll(before)) {
    found.push({
      minor: parseMinorUnits(match[2], match[3]),
      currency: CURRENCY_SYMBOLS[match[1]] ?? "USD",
    });
  }
  for (const match of line.matchAll(after)) {
    found.push({
      minor: parseMinorUnits(match[1], match[2]),
      currency: match[3],
    });
  }
  return found.filter(
    (entry) => entry.minor > 0 && Number.isSafeInteger(entry.minor),
  );
}

/**
 * Find EINs: 12-3456789, or nine digits labelled as an EIN or tax ID
 * @param text - Receipt text
 * @returns Distinct nine-digit EINs
 */
export function findEins(text: string): string[] {
  const eins = new Set<string>();
  for (const m of text.matchAll(/(?<![\d-])(\d{2})-(\d{7})(?![\d-])/g)) {
    eins.add(m[1] + m[2]);
  }
  const labelled =
    /\b(?:EIN|E\.I\.N\.|Tax[\s-]?ID|Federal Tax ID|Tax Identification Number|TIN)\b[^\d\n]{0,20}(\d{9})(?!\d)/gi;
  for (const m of text.matchAll(labelled)) eins.add(m[1]);
  return [...eins];
}

/**
 * Record a unique country and tax ID candidate pair
 * @param results - Output candidate list
 * @param seen - Deduplication key set
 * @param country - Two-letter ISO country code
 * @param id - Normalized tax ID value
 */
function addTaxIdCandidate(
  results: TaxIdCandidate[],
  seen: Set<string>,
  country: string,
  id: string,
): void {
  const key = `${country}:${id}`;
  if (seen.has(key)) return;
  seen.add(key);
  results.push({ country, id });
}

/**
 * Find charity tax IDs and registration numbers across US, Canada, UK and Mexico
 * @param text - Receipt text
 * @returns Distinct candidates with inferred country code
 */
export function findTaxIds(text: string): TaxIdCandidate[] {
  const seen = new Set<string>();
  const results: TaxIdCandidate[] = [];

  // Canada CRA Registered Charity Number (e.g. 123456789 RR 0001 or 123456789RR0001)
  for (const match of text.matchAll(/\b(\d{9})\s*RR\s*(\d{4})\b/gi)) {
    addTaxIdCandidate(results, seen, "CA", `${match[1]}RR${match[2]}`);
  }
  // Mexico RFC when explicitly labelled
  for (const match of text.matchAll(
    /\bRFC\b[:\s#-]*([A-ZÑ&]{3,4}-?\d{6}-?[A-Z0-9]{3})\b/gi,
  )) {
    addTaxIdCandidate(
      results,
      seen,
      "MX",
      match[1].toUpperCase().replace(/-/g, ""),
    );
  }
  // UK Registered Charity Number ("Registered Charity No. 202918")
  for (const match of text.matchAll(
    /\b(?:registered charity|charity)\s*(?:number|no)\.?[:\s#-]*([A-Z0-9-]{6,10})\b/gi,
  )) {
    const cleaned = match[1].toUpperCase();
    // Skip if it's actually a Canadian RR number already matched
    if (!/^\d{9}/.test(cleaned)) {
      addTaxIdCandidate(results, seen, "GB", cleaned);
    }
  }
  // US EINs
  for (const ein of findEins(text)) {
    addTaxIdCandidate(results, seen, "US", ein);
  }
  return results;
}

/**
 * Read the header block of the innermost forwarded message
 * @param text - Email text
 * @returns Sender and date of the original message
 */
export function parseForwardedHeaders(text: string): {
  from: string | null;
  date: string | null;
} {
  let rest = text;
  let from: string | null = null;
  let date: string | null = null;
  // Walk into each forwarded block; the last one is the original message
  for (let guard = 0; guard < 5; guard++) {
    const marker = FORWARD_MARKERS.exec(rest);
    if (!marker) break;
    rest = rest.slice(marker.index + marker[0].length);
    const block = rest
      .split(/\r?\n\s*\r?\n/)
      .slice(0, 2)
      .join("\n");
    const fromMatch = /^\s*From:\s*(.+)$/im.exec(block);
    const dateMatch = /^\s*(?:Date|Sent):\s*(.+)$/im.exec(block);
    if (fromMatch) from = fromMatch[1].trim();
    if (dateMatch) date = dateMatch[1].trim();
  }
  return { from, date };
}

/**
 * Read a date from a header such as "Mon, Dec 15, 2026 at 10:00 AM"
 * @param value - Header value
 * @returns YYYY-MM-DD, or null
 */
export function dateFromHeader(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const fromText = datesInLine(value)[0];
  if (fromText) return fromText;
  // RFC 5322: "Mon, 15 Dec 2026 10:00:00 -0500"
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

const GENERIC_SENDER_NAMES = new Set([
  "mail",
  "email",
  "e-mail",
  "info",
  "noreply",
  "no-reply",
  "no reply",
  "donotreply",
  "do-not-reply",
  "do not reply",
  "receipt",
  "receipts",
  "donation",
  "donations",
  "giving",
  "support",
  "hello",
  "contact",
  "admin",
  "team",
  "billing",
  "finance",
  "notification",
  "notifications",
]);

/**
 * The display name of a sender, e.g. "Red Cross" from "Red Cross <x@y.org>",
 * skipping generic mailbox names such as "mail", "noreply", or "receipts".
 * @param sender - From header
 * @returns The name, or null
 */
function senderName(sender: string | null): string | null {
  if (!sender) return null;
  const match = /^\s*"?([^"<]+?)"?\s*</.exec(sender);
  const name = match?.[1]?.trim() ?? null;
  if (!name || /@/.test(name) || name.length > 120) return null;
  if (GENERIC_SENDER_NAMES.has(name.toLowerCase())) return null;
  return name;
}

/**
 * Read a receipt
 * @param text - Text of the receipt (email body, PDF text layer, or both)
 * @param meta - Email headers, when it came as an email
 * @returns What was found
 */
export function analyzeReceipt(
  text: string,
  meta: EmailMeta = {},
): ReceiptFindings {
  const lines = linesOf(text);
  const amounts: AmountCandidate[] = [];
  const dates: DateCandidate[] = [];
  for (const line of lines) {
    for (const amount of amountsInLine(line)) {
      if (!amounts.some((a) => a.minor === amount.minor && a.line === line)) {
        amounts.push({ ...amount, line: line.slice(0, 160) });
      }
    }
    for (const iso of datesInLine(line)) {
      if (!dates.some((d) => d.iso === iso && d.line === line)) {
        dates.push({ iso, line: line.slice(0, 160) });
      }
    }
  }

  const forwarded = parseForwardedHeaders(text);
  const originalSender = forwarded.from ?? meta.from ?? null;
  const originalDate = dateFromHeader(forwarded.date ?? meta.date ?? null);
  const haystack = `${originalSender ?? ""}\n${meta.subject ?? ""}\n${text}`;

  const intermediary =
    INTERMEDIARIES.find(([pattern]) => pattern.test(haystack))?.[1] ?? null;
  const platform =
    PLATFORMS.find(([pattern]) => pattern.test(haystack))?.[1] ?? null;
  const isGiveProtocolReceipt =
    /giveprotocol\.io/i.test(originalSender ?? "") ||
    (/Give Protocol Foundation/i.test(text) && /giveprotocol\.io/i.test(text));

  const statesNoGoodsOrServices =
    /no (?:goods or services|goods,? services,? or benefits|goods\/services)[^.\n]{0,80}(?:provided|received|given|exchange)/i.test(
      text,
    ) || /(?:did not|didn't) receive any goods or services/i.test(text);
  const mentionsGoodsOrServices =
    /fair market value|value of (?:the )?(?:goods|benefits|services)|goods (?:and|or) services (?:valued|worth|received)/i.test(
      text,
    );
  const mentionsRecurring =
    /\b(?:monthly|recurring|every month|quarterly|annual(?:ly)? recurring)\b/i.test(
      haystack,
    );

  const refMatch =
    /\b(?:receipt|confirmation|transaction|reference|donation)\s*(?:no\.?|number|#|id)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{3,29})\b/i.exec(
      text,
    );

  const eins = findEins(text);
  const taxIds = findTaxIds(text);
  const uniqueTaxCountries = [...new Set(taxIds.map((t) => t.country))];
  let inferredCountry: string | null = null;
  if (uniqueTaxCountries.length === 1) {
    inferredCountry = uniqueTaxCountries[0];
  } else if (/\b501\s*\(\s*c\s*\)\s*\(\s*3\s*\)/i.test(text)) {
    inferredCountry = "US";
  }

  return {
    readable: text.replace(/\s/g, "").length >= MIN_READABLE_CHARS,
    amounts,
    dates,
    eins,
    taxIds,
    inferredCountry,
    originalSender,
    originalDate,
    platform,
    intermediary,
    isGiveProtocolReceipt,
    statesNoGoodsOrServices,
    mentionsGoodsOrServices,
    mentionsRecurring,
    receiptRef: refMatch?.[1] ?? null,
  };
}

/**
 * The one value left, if exactly one distinct value remains
 * @param values - Candidate values
 * @returns The value, or null when there are none or several
 */
function single<T>(values: T[]): T | null {
  const distinct = [...new Set(values.map((v) => JSON.stringify(v)))];
  return distinct.length === 1 ? (JSON.parse(distinct[0]) as T) : null;
}

const DONATION_LINE = /donat|gift|contribut|pledge/i;
const GIFT_LINE = /donat|gift|contribut|amount|total|paid|charged/i;
const NOT_GIFT_LINE =
  /\bfee|tip\b|tips\b|processing|shipping|subtotal|tax\b|balance|goal|raised|match/i;
const DATE_LINE = /date|donat|gift|received|transaction|paid|processed/i;

/**
 * Populate a suggested field and mark it as pre-filled when a value is present
 * @param record - Draft gift record being populated
 * @param prefilled - Set of fields populated automatically
 * @param field - Field key to populate
 * @param value - Suggested value, if any
 */
function setSuggestedField<K extends PrefilledField>(
  record: GiftRecordV1,
  prefilled: Set<PrefilledField>,
  field: K,
  value: GiftRecordV1[K] | null | undefined,
): void {
  if (value === null || value === undefined) return;
  record[field] = value;
  prefilled.add(field);
}

/**
 * Whether an amount candidate line represents a gift rather than a fee or deductible note
 * @param candidate - Amount candidate extracted from a line
 * @returns True when eligible for automatic gift amount suggestion
 */
function isUsableGiftAmount(candidate: AmountCandidate): boolean {
  return (
    !NOT_GIFT_LINE.test(candidate.line) && !/deductible/i.test(candidate.line)
  );
}

/**
 * Pick a single distinct minor-amount/currency pair from candidate lines
 * @param list - Candidate amount entries
 * @returns The single distinct amount, or null if zero or multiple exist
 */
function pickSingleAmount(
  list: AmountCandidate[],
): { minor: number; currency: string } | null {
  return single(list.map(({ minor, currency }) => ({ minor, currency })));
}

/**
 * Pre-fill a record from what was found. A field is filled only when the
 * receipt is clear about it; the rest stay blank for the donor.
 * @param findings - What the reader found
 * @returns The suggested record and which fields were filled
 */
export function suggestRecord(findings: ReceiptFindings): {
  record: GiftRecordV1;
  prefilled: Set<PrefilledField>;
} {
  const record = emptyRecord();
  const prefilled = new Set<PrefilledField>();

  const pickedTaxId = single(findings.taxIds);
  setSuggestedField(record, prefilled, "charity_tax_id", pickedTaxId?.id);
  setSuggestedField(
    record,
    prefilled,
    "charity_country",
    pickedTaxId?.country ?? findings.inferredCountry,
  );

  // A line naming the gift beats a total, which may include tips or fees
  const amount =
    pickSingleAmount(findings.amounts) ??
    pickSingleAmount(
      findings.amounts.filter(
        (candidate) =>
          isUsableGiftAmount(candidate) && DONATION_LINE.test(candidate.line),
      ),
    ) ??
    pickSingleAmount(
      findings.amounts.filter(
        (candidate) =>
          isUsableGiftAmount(candidate) && GIFT_LINE.test(candidate.line),
      ),
    );
  if (amount) {
    setSuggestedField(record, prefilled, "amount_minor", amount.minor);
    setSuggestedField(record, prefilled, "currency", amount.currency);
  }
  const deductible = single(
    findings.amounts
      .filter(
        (candidate) =>
          /deductible/i.test(candidate.line) &&
          !/non-?deductible/i.test(candidate.line),
      )
      .map((candidate) => candidate.minor),
  );
  setSuggestedField(record, prefilled, "deductible_amount_minor", deductible);

  const date =
    single(
      findings.dates
        .filter((candidate) => DATE_LINE.test(candidate.line))
        .map((candidate) => candidate.iso),
    ) ??
    single(findings.dates.map((candidate) => candidate.iso)) ??
    findings.originalDate;
  setSuggestedField(record, prefilled, "donated_at", date);

  if (findings.statesNoGoodsOrServices) {
    setSuggestedField(record, prefilled, "goods_or_services_provided", false);
  }
  if (findings.mentionsRecurring) {
    setSuggestedField(record, prefilled, "is_recurring", true);
  }
  setSuggestedField(record, prefilled, "vendor_platform", findings.platform);
  setSuggestedField(
    record,
    prefilled,
    "external_receipt_ref",
    findings.receiptRef,
  );

  if (findings.intermediary) {
    setSuggestedField(record, prefilled, "charity_name", findings.intermediary);
  } else if (!findings.platform) {
    setSuggestedField(
      record,
      prefilled,
      "charity_name",
      senderName(findings.originalSender),
    );
  }
  return { record, prefilled };
}
