/**
 * Deterministic candidate extraction from approved redacted receipt text and
 * truth-table mapping of TypeSafe Jev answers to draft `GiftRecordV1` fields.
 *
 * Receipt text and model answers are treated as untrusted:
 * - Every string field value comes from an exact pre-parsed span of the
 *   donor-approved redacted text or a fixed ISO code, never free-form model
 *   generation.
 * - `deductible_amount_minor` is populated ONLY when its companion Noul
 *   (`states_deductible_amount`) crosses `JEV_NOUL_YES_THRESHOLD`.
 * - Answers only pre-fill form fields for the donor to inspect and confirm;
 *   they never trigger saves, lookups, or other actions.
 * @module lib/privateGiving/receipt/jevSuggest
 */

import {
  emptyRecord,
  formatMinorForInput,
  LIMITS,
  parseGiftRecord,
  RECORD_SCHEMA_VERSION,
  type GiftRecordV1,
} from "../recordSchema";
import {
  analyzeReceipt,
  type PrefilledField,
  type ReceiptFindings,
} from "./receiptExtract";
import {
  JEV_CHOICE_MIN_PROBABILITY,
  JEV_COUNTRY_CRITERIA,
  JEV_NOUL_NO_THRESHOLD,
  JEV_NOUL_YES_THRESHOLD,
  JEV_QUESTION_IDS,
  type JevAmountOption,
  type JevAnswer,
  type JevChoiceAnswer,
  type JevDateOption,
  type JevNoulAnswer,
  type JevOrganizationOption,
  type JevReceiptCandidates,
  type JevResponsePayload,
  type JevTaxIdOption,
} from "./jevQuestions";

const MAX_CANDIDATE_OPTIONS = 12;

/** Known software/payment platforms that are not charities themselves */
const SOFTWARE_PLATFORMS = new Set([
  "givebutter",
  "classy",
  "gofundme",
  "donorbox",
  "blackbaud",
  "bonterra",
  "everyaction",
  "every.org",
  "justgiving",
  "paypal",
  "venmo",
  "stripe",
  "bloomerang",
  "kindful",
  "qgiv",
  "funraise",
  "donately",
  "daffy",
]);

const ORG_CAPTURE_PATTERNS: readonly RegExp[] = [
  // "From: Hope Kitchen via Givebutter"
  /^\s*From:\s*"?([^"<\n]{2,90}?)\s+via\s+[A-Za-z0-9 .'-]+"?/gim,
  // "From: "Springfield Food Bank" <[REDACTED_EMAIL]>"
  /^\s*From:\s*"?([^"<\n[\]]{3,90}?)"?\s*(?:<|\[REDACTED)/gim,
  // "Charity Name: X", "Organization: X", "Recommended charity: X", "Beneficiary: X"
  /^\s*(?:Charity|Organization|Organisation|Nonprofit|Beneficiary|Recipient|Recommended\s+charity|Donee)(?:\s+Name)?\s*:\s*([^\n[\]]{3,100})$/gim,
  // "Thank you for your gift to Hope Kitchen!" / "donation to X." / "supporting X!"
  /\b(?:gift|donation|contribution|contributing|donating|giving)\s+to\s+([A-Z][A-Za-z0-9&'’., -]{2,80}?)(?:[!.,;\n]|$)/gu,
  /\bsupporting\s+([A-Z][A-Za-z0-9&'’., -]{2,80}?)(?:[!.,;\n]|$)/gu,
  // "Hope Kitchen is a 501(c)(3)" / "Oxfam is a Registered Charity"
  /\b([A-Z][A-Za-z0-9&'’., -]{2,80}?)\s+is\s+a\s+(?:501\s*\(\s*c\s*\)\s*\(\s*3\s*\)|registered\s+(?:charity|nonprofit|501)|tax-exempt|charitable\s+organization)/giu,
  // "Direct Relief (EIN 95-1831116)"
  /^([A-Z][A-Za-z0-9&'’., -]{2,80}?)\s*\((?:EIN|Federal\s+Tax\s+ID|Tax\s+ID|Registered\s+Charity)/gimu,
];

const NON_ORG_PHRASE =
  /^(?:your|our|the|this|that|monthly|recurring|one-time|official|tax|donation|receipt|invoice|summary|total|amount|date|subject|fwd|fw|re|dear|hello|hi|thank|no\s+goods|give\s+protocol)\b/i;

/**
 * Turn text into a descriptive `[a-z0-9_]` key suitable for TypeSafe Choice criteria
 * @param prefix - Key prefix such as `org` or `usd`
 * @param label - Human-readable label
 * @param used - Already-assigned keys in the same Choice criteria object
 * @returns Unique descriptive option key
 */
function makeOptionKey(
  prefix: string,
  label: string,
  used: Set<string>,
): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 44);
  const base = `${cleanPrefix || "opt"}_${slug || "item"}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Clean a candidate organization span from redacted text and reject noise
 * @param raw - Matched text span
 * @returns Sanitized candidate name, or null when invalid
 */
function cleanOrganizationSpan(raw: string): string | null {
  const cleaned = raw
    .replace(/\[REDACTED_[A-Z_]+\]/g, "")
    .replace(/[<>"]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.,;:!\s-]+$/, "")
    .trim();
  if (cleaned.length < 3 || cleaned.length > 100) return null;
  if (/[@$€£]|\b\d{4}-\d{2}-\d{2}\b|^\d+$/u.test(cleaned)) return null;
  if (NON_ORG_PHRASE.test(cleaned)) return null;
  if (SOFTWARE_PLATFORMS.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

/**
 * Extract candidate organization names strictly from approved redacted text
 * @param redactedText - Donor-approved redacted receipt text
 * @param findings - Deterministic findings on the redacted text
 * @returns Up to `MAX_CANDIDATE_OPTIONS` organization candidates
 */
export function extractOrganizationCandidates(
  redactedText: string,
  findings: ReceiptFindings,
): JevOrganizationOption[] {
  const seenNames = new Set<string>();
  const usedKeys = new Set<string>();
  const options: JevOrganizationOption[] = [];

  /**
   * Append a sanitized, unique organization candidate when space remains
   * @param rawName - Candidate organization text span
   * @param sourceLine - Source line where the candidate appeared
   */
  const pushCandidate = (rawName: string, sourceLine: string): void => {
    if (options.length >= MAX_CANDIDATE_OPTIONS) return;
    const name = cleanOrganizationSpan(rawName);
    if (!name) return;
    const normalized = name.toLowerCase();
    if (seenNames.has(normalized)) return;
    seenNames.add(normalized);
    options.push({
      optionKey: makeOptionKey("org", name, usedKeys),
      name,
      line: sourceLine.replace(/\s+/g, " ").trim().slice(0, 140),
    });
  };

  if (findings.intermediary) {
    pushCandidate(findings.intermediary, findings.intermediary);
  }

  for (const pattern of ORG_CAPTURE_PATTERNS) {
    const flags = pattern.flags.includes("g")
      ? pattern.flags
      : `${pattern.flags}g`;
    const regex = new RegExp(pattern.source, flags);
    for (const match of redactedText.matchAll(regex)) {
      if (match[1]) {
        pushCandidate(match[1], match[0]);
      }
    }
  }

  // Also check short title-like header lines near the top of the receipt
  const lines = redactedText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12);

  for (const line of lines) {
    if (
      !line.includes(":") &&
      !line.includes("[REDACTED") &&
      !/\d{3,}/.test(line) &&
      /^[A-Z][A-Za-z0-9&'’., -]{3,65}$/u.test(line)
    ) {
      pushCandidate(line, line);
    }
  }

  return options;
}

/**
 * Extract all deterministic candidate sets strictly from approved redacted text
 * @param redactedText - Exact redacted receipt text approved by the donor
 * @returns Candidate amounts, dates, organizations, and charity tax IDs
 */
export function extractJevCandidates(
  redactedText: string,
): JevReceiptCandidates {
  const findings = analyzeReceipt(redactedText);

  const amountKeys = new Set<string>();
  const seenAmounts = new Set<string>();
  const amounts: JevAmountOption[] = [];
  for (const entry of findings.amounts) {
    if (amounts.length >= MAX_CANDIDATE_OPTIONS) break;
    const dedupKey = `${entry.currency}:${entry.minor}`;
    if (seenAmounts.has(dedupKey)) continue;
    seenAmounts.add(dedupKey);
    const major = formatMinorForInput(entry.minor);
    const displayAmount = `${entry.currency} ${major}`;
    amounts.push({
      optionKey: makeOptionKey(entry.currency, major, amountKeys),
      minor: entry.minor,
      currency: entry.currency,
      displayAmount,
      line: entry.line.slice(0, 140),
    });
  }

  const dateKeys = new Set<string>();
  const seenDates = new Set<string>();
  const dates: JevDateOption[] = [];
  for (const entry of findings.dates) {
    if (dates.length >= MAX_CANDIDATE_OPTIONS) break;
    if (seenDates.has(entry.iso)) continue;
    seenDates.add(entry.iso);
    dates.push({
      optionKey: makeOptionKey("date", entry.iso, dateKeys),
      iso: entry.iso,
      line: entry.line.slice(0, 140),
    });
  }

  const taxKeys = new Set<string>();
  const taxIds: JevTaxIdOption[] = findings.taxIds
    .slice(0, MAX_CANDIDATE_OPTIONS)
    .map((entry) => ({
      optionKey: makeOptionKey(`tax_${entry.country}`, entry.id, taxKeys),
      id: entry.id,
      country: entry.country,
    }));

  const organizations = extractOrganizationCandidates(redactedText, findings);

  return {
    amounts,
    dates,
    organizations,
    taxIds,
  };
}

/**
 * Read a calibrated Noul score (`0..1`), or null if absent/invalid
 * @param answers - Map of Jev answers
 * @param id - Question ID
 * @returns Probability in `[0, 1]`, or null
 */
function readNoul(
  answers: Record<string, JevAnswer>,
  id: string,
): number | null {
  const answer = answers[id] as JevNoulAnswer | undefined;
  if (!answer || answer.type !== "noul") return null;
  if (
    typeof answer.noul !== "number" ||
    Number.isNaN(answer.noul) ||
    answer.noul < 0 ||
    answer.noul > 1
  ) {
    return null;
  }
  return answer.noul;
}

/**
 * Read the winning option key of a Choice answer when its probability crosses
 * `JEV_CHOICE_MIN_PROBABILITY`.
 * @param answers - Map of Jev answers
 * @param id - Question ID
 * @returns Top option key, or null when missing or below threshold
 */
function readChoiceTop(
  answers: Record<string, JevAnswer>,
  id: string,
): string | null {
  const answer = answers[id] as JevChoiceAnswer | undefined;
  if (
    !answer ||
    answer.type !== "choice" ||
    typeof answer.choice !== "string"
  ) {
    return null;
  }
  const probability = answer.probabilities?.[answer.choice];
  if (
    typeof probability !== "number" ||
    !Number.isFinite(probability) ||
    probability < JEV_CHOICE_MIN_PROBABILITY ||
    probability > 1
  ) {
    return null;
  }
  return answer.choice;
}

/**
 * Resolve a mutually-exclusive pair of Nouls into a boolean or null (blank)
 * @param yesScore - Noul score for the positive case
 * @param noScore - Noul score for the opposite case
 * @returns True, false, or null when unsettled or contradictory
 */
function resolvePairedNouls(
  yesScore: number | null,
  noScore: number | null,
): boolean | null {
  if (
    yesScore !== null &&
    yesScore >= JEV_NOUL_YES_THRESHOLD &&
    (noScore === null || noScore <= JEV_NOUL_NO_THRESHOLD)
  ) {
    return true;
  }
  if (
    noScore !== null &&
    noScore >= JEV_NOUL_YES_THRESHOLD &&
    (yesScore === null || yesScore <= JEV_NOUL_NO_THRESHOLD)
  ) {
    return false;
  }
  return null;
}

/**
 * Resolve amount and deductible amount suggestions using companion Nouls
 * @param answers - Validated Jev answers
 * @param amounts - Pre-parsed amount options
 * @param draft - Draft record being populated
 * @param prefilled - Set of populated fields
 */
function applyAmountAnswers(
  answers: Record<string, JevAnswer>,
  amounts: JevAmountOption[],
  draft: GiftRecordV1,
  prefilled: Set<PrefilledField>,
): void {
  const hasGiftAmount = readNoul(answers, JEV_QUESTION_IDS.hasGiftAmount);
  let chosenGiftAmount: JevAmountOption | undefined;

  if (
    hasGiftAmount !== null &&
    hasGiftAmount >= JEV_NOUL_YES_THRESHOLD &&
    amounts.length > 0
  ) {
    if (amounts.length === 1) {
      chosenGiftAmount = amounts[0];
    } else {
      const choiceKey = readChoiceTop(answers, JEV_QUESTION_IDS.giftAmount);
      chosenGiftAmount = amounts.find(
        (option) => option.optionKey === choiceKey,
      );
    }
  }

  if (chosenGiftAmount) {
    draft.amount_minor = chosenGiftAmount.minor;
    draft.currency = chosenGiftAmount.currency;
    prefilled.add("amount_minor");
    prefilled.add("currency");
  }

  // Companion Noul check: leave deductible_amount_minor blank unless explicitly stated
  const statesDeductible = readNoul(
    answers,
    JEV_QUESTION_IDS.statesDeductibleAmount,
  );
  if (
    statesDeductible === null ||
    statesDeductible < JEV_NOUL_YES_THRESHOLD ||
    amounts.length === 0
  ) {
    return;
  }

  const deductibleOption =
    amounts.length === 1
      ? amounts[0]
      : amounts.find(
          (option) =>
            option.optionKey ===
            readChoiceTop(answers, JEV_QUESTION_IDS.deductibleAmount),
        );

  if (
    deductibleOption &&
    (!draft.currency || deductibleOption.currency === draft.currency)
  ) {
    draft.deductible_amount_minor = deductibleOption.minor;
    prefilled.add("deductible_amount_minor");
    if (!draft.currency) {
      draft.currency = deductibleOption.currency;
      prefilled.add("currency");
    }
  }
}

/**
 * Resolve organization name, tax ID, and country suggestions from Jev answers
 * @param answers - Validated Jev answers
 * @param candidates - Pre-parsed receipt candidates
 * @param draft - Draft record being populated
 * @param prefilled - Set of populated fields
 */
function applyOrganizationAnswers(
  answers: Record<string, JevAnswer>,
  candidates: JevReceiptCandidates,
  draft: GiftRecordV1,
  prefilled: Set<PrefilledField>,
): void {
  if (candidates.organizations.length === 1) {
    const isCharity = readNoul(
      answers,
      JEV_QUESTION_IDS.isSingleCandidateCharity,
    );
    if (isCharity !== null && isCharity >= JEV_NOUL_YES_THRESHOLD) {
      draft.charity_name = candidates.organizations[0].name.slice(
        0,
        LIMITS.text,
      );
      prefilled.add("charity_name");
    }
  } else if (candidates.organizations.length >= 2) {
    const hasCharity = readNoul(answers, JEV_QUESTION_IDS.hasCharityName);
    const chosenKey = readChoiceTop(answers, JEV_QUESTION_IDS.charityName);
    const chosenOrg = candidates.organizations.find(
      (option) => option.optionKey === chosenKey,
    );
    if (
      hasCharity !== null &&
      hasCharity >= JEV_NOUL_YES_THRESHOLD &&
      chosenOrg
    ) {
      draft.charity_name = chosenOrg.name.slice(0, LIMITS.text);
      prefilled.add("charity_name");
    }
  }

  if (candidates.taxIds.length === 1) {
    draft.charity_tax_id = candidates.taxIds[0].id;
    draft.charity_country = candidates.taxIds[0].country;
    prefilled.add("charity_tax_id");
    prefilled.add("charity_country");
  } else if (candidates.taxIds.length >= 2) {
    const hasTaxId = readNoul(answers, JEV_QUESTION_IDS.hasCharityTaxId);
    const chosenTaxKey = readChoiceTop(answers, JEV_QUESTION_IDS.charityTaxId);
    const chosenTax = candidates.taxIds.find(
      (option) => option.optionKey === chosenTaxKey,
    );
    if (hasTaxId !== null && hasTaxId >= JEV_NOUL_YES_THRESHOLD && chosenTax) {
      draft.charity_tax_id = chosenTax.id;
      draft.charity_country = chosenTax.country;
      prefilled.add("charity_tax_id");
      prefilled.add("charity_country");
    }
  }

  if (!draft.charity_country) {
    const statesCountry = readNoul(
      answers,
      JEV_QUESTION_IDS.statesCharityCountry,
    );
    const countryKey = readChoiceTop(answers, JEV_QUESTION_IDS.charityCountry);
    const mappedCountry = countryKey
      ? JEV_COUNTRY_CRITERIA[countryKey]?.code
      : undefined;
    if (
      statesCountry !== null &&
      statesCountry >= JEV_NOUL_YES_THRESHOLD &&
      mappedCountry
    ) {
      draft.charity_country = mappedCountry;
      prefilled.add("charity_country");
    }
  }
}

/**
 * Map validated Jev answers and pre-parsed candidates into a validated draft
 * `GiftRecordV1` and the set of fields suggested by Jev.
 * @param response - Answer payload from the relay Edge Function
 * @param candidates - Deterministic candidates extracted from the redacted text
 * @returns Sanitized draft record and set of prefilled fields
 */
export function applyJevAnswers(
  response: JevResponsePayload,
  candidates: JevReceiptCandidates,
): {
  record: GiftRecordV1;
  prefilled: Set<PrefilledField>;
} {
  const answers = response.answers ?? {};
  const draft = emptyRecord();
  const prefilled = new Set<PrefilledField>();

  applyAmountAnswers(answers, candidates.amounts, draft, prefilled);

  // Gift date
  const hasDate = readNoul(answers, JEV_QUESTION_IDS.hasGiftDate);
  if (
    hasDate !== null &&
    hasDate >= JEV_NOUL_YES_THRESHOLD &&
    candidates.dates.length > 0
  ) {
    const chosenDate =
      candidates.dates.length === 1
        ? candidates.dates[0]
        : candidates.dates.find(
            (option) =>
              option.optionKey ===
              readChoiceTop(answers, JEV_QUESTION_IDS.giftDate),
          );
    if (chosenDate) {
      draft.donated_at = chosenDate.iso;
      prefilled.add("donated_at");
    }
  }

  applyOrganizationAnswers(answers, candidates, draft, prefilled);

  // Goods or services truth table (true = some received, false = none received)
  const goodsProvided = resolvePairedNouls(
    readNoul(answers, JEV_QUESTION_IDS.statesGoodsOrServicesProvided),
    readNoul(answers, JEV_QUESTION_IDS.statesNoGoodsOrServices),
  );
  if (goodsProvided !== null) {
    draft.goods_or_services_provided = goodsProvided;
    prefilled.add("goods_or_services_provided");
  }

  // Recurring truth table (true = recurring, false = one-time)
  const recurring = resolvePairedNouls(
    readNoul(answers, JEV_QUESTION_IDS.statesRecurringGift),
    readNoul(answers, JEV_QUESTION_IDS.statesOneTimeGift),
  );
  if (recurring !== null) {
    draft.is_recurring = recurring;
    prefilled.add("is_recurring");
  }

  // Pass through recordSchema validation so untrusted spans cannot violate field rules
  const validated = parseGiftRecord({
    ...draft,
    schema_version: RECORD_SCHEMA_VERSION,
  });
  if (!validated.record) {
    return { record: emptyRecord(), prefilled: new Set() };
  }

  for (const field of [...prefilled]) {
    if (
      validated.errors.includes(field) ||
      validated.record[field] === null ||
      validated.record[field] === undefined
    ) {
      prefilled.delete(field);
    }
  }

  return { record: validated.record, prefilled };
}
