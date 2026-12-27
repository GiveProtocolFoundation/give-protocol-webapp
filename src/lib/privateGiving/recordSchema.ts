/**
 * The fields of a private giving record, version 1.
 *
 * This is the plaintext that is encrypted into `encrypted_payload` and the
 * `data` of each record in a backup file. Every field except `schema_version`
 * is optional: a receipt that could not be read is still saved, and the donor
 * fills in the rest later. Donors may edit any field.
 * @module lib/privateGiving/recordSchema
 */

import { PrivateGivingError } from "./errors";

export const RECORD_SCHEMA_VERSION = 1;

/** Result of looking a charity up on a published national registry, as a dated fact */
export interface RegistryLookupResult {
  /** Short display name of the published registry, e.g. "IRS", "CRA", "Charity Commission", "SAT" */
  registry_name: string;
  /** ISO 3166-1 alpha-2 country code of the registry, e.g. "US" */
  country: string;
  /** Whether the organization was found on the published list */
  on_list: boolean;
  /** Date of the list that was checked, YYYY-MM-DD */
  list_date: string | null;
  /** Name as written on the list, when found */
  listed_name?: string | null;
  /** Tax ID / registration number as written on the list, when found */
  listed_tax_id?: string | null;
}

/** One gift, as the donor recorded it */
export interface GiftRecordV1 {
  schema_version: 1;
  charity_name?: string | null;
  /** ISO 3166-1 alpha-2 country code of the organization, e.g. "US", "CA", "GB", "MX" */
  charity_country?: string | null;
  /** National tax ID or charity registration number (9 digits for US EIN) */
  charity_tax_id?: string | null;
  /** Amount paid, in minor units (cents) */
  amount_minor?: number | null;
  /** Amount the receipt states as deductible, in minor units */
  deductible_amount_minor?: number | null;
  /** ISO 4217, e.g. USD */
  currency?: string | null;
  /** YYYY-MM-DD */
  donated_at?: string | null;
  goods_or_services_provided?: boolean | null;
  is_recurring?: boolean | null;
  /** Where the gift was made, e.g. "Givebutter" */
  vendor_platform?: string | null;
  /** Receipt or confirmation number */
  external_receipt_ref?: string | null;
  registry_lookup_result?: RegistryLookupResult | null;
  notes?: string | null;
}

/** A decrypted record with its row metadata */
export interface StoredGiftRecord {
  id: string;
  created_at: string;
  updated_at: string;
  data: GiftRecordV1;
}

export const LIMITS = {
  text: 200,
  notes: 2000,
  ref: 100,
  taxId: 40,
  /** 1 billion in major units */
  maxMinor: 100_000_000_000,
} as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const COUNTRY = /^[A-Z]{2}$/;
const US_EIN = /^\d{9}$/;
const GENERIC_TAX_ID = /^[A-Za-z0-9][A-Za-z0-9 ./-]{0,38}[A-Za-z0-9]$/;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Whether text is a real calendar date written YYYY-MM-DD
 * @param value - Text to check
 * @returns True for a valid date
 */
export function isIsoDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d &&
    y >= 1900 &&
    y <= 2200
  );
}

/**
 * Whether text is a UUID
 * @param value - Text to check
 * @returns True for a UUID
 */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * An empty record
 * @returns A record with no fields filled in
 */
export function emptyRecord(): GiftRecordV1 {
  return { schema_version: RECORD_SCHEMA_VERSION };
}

/**
 * Read optional text
 * @param value - Raw value
 * @param max - Longest allowed
 * @param field - Field name, for the error list
 * @param errors - Collected errors
 * @returns Trimmed text, or null when blank
 */
function optionalText(
  value: unknown,
  max: number,
  field: string,
  errors: string[],
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    errors.push(field);
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > max) errors.push(field);
  return trimmed === "" ? null : trimmed.slice(0, max);
}

/**
 * Read an optional amount in minor units
 * @param value - Raw value
 * @param field - Field name
 * @param errors - Collected errors
 * @returns The amount, or null
 */
function optionalMinor(
  value: unknown,
  field: string,
  errors: string[],
): number | null {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > LIMITS.maxMinor
  ) {
    errors.push(field);
    return null;
  }
  return value;
}

/**
 * Read an optional true/false
 * @param value - Raw value
 * @param field - Field name
 * @param errors - Collected errors
 * @returns The value, or null
 */
function optionalBoolean(
  value: unknown,
  field: string,
  errors: string[],
): boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "boolean") {
    errors.push(field);
    return null;
  }
  return value;
}

/**
 * Read an optional registry lookup result (also accepting legacy irs_list_result)
 * @param rawRegistry - Raw registry_lookup_result value
 * @param rawLegacyIrs - Raw legacy irs_list_result value
 * @param errors - Collected errors
 * @returns The normalized result, or null
 */
function optionalRegistryResult(
  rawRegistry: unknown,
  rawLegacyIrs: unknown,
  errors: string[],
): RegistryLookupResult | null {
  if (rawRegistry !== undefined && rawRegistry !== null) {
    if (typeof rawRegistry !== "object" || Array.isArray(rawRegistry)) {
      errors.push("registry_lookup_result");
      return null;
    }
    const raw = rawRegistry as Record<string, unknown>;
    if (typeof raw.on_list !== "boolean") {
      errors.push("registry_lookup_result");
      return null;
    }
    const registryName = optionalText(
      raw.registry_name,
      60,
      "registry_lookup_result",
      errors,
    );
    const rawCountry = optionalText(
      raw.country,
      2,
      "registry_lookup_result",
      errors,
    );
    const country = rawCountry ? rawCountry.toUpperCase() : null;
    if (!registryName || !country || !COUNTRY.test(country)) {
      errors.push("registry_lookup_result");
      return null;
    }
    const listDate =
      typeof raw.list_date === "string" && isIsoDate(raw.list_date)
        ? raw.list_date
        : null;
    const listedTaxId = optionalText(
      raw.listed_tax_id ?? raw.listed_ein,
      LIMITS.taxId,
      "registry_lookup_result",
      errors,
    );
    return {
      registry_name: registryName,
      country,
      on_list: raw.on_list,
      list_date: listDate,
      listed_name: optionalText(
        raw.listed_name,
        LIMITS.text,
        "registry_lookup_result",
        errors,
      ),
      listed_tax_id: listedTaxId,
    };
  }

  // Backward compatibility with earlier irs_list_result payloads/backups
  if (rawLegacyIrs !== undefined && rawLegacyIrs !== null) {
    if (typeof rawLegacyIrs !== "object" || Array.isArray(rawLegacyIrs)) {
      errors.push("registry_lookup_result");
      return null;
    }
    const raw = rawLegacyIrs as Record<string, unknown>;
    if (typeof raw.on_list !== "boolean") {
      errors.push("registry_lookup_result");
      return null;
    }
    const listDate =
      typeof raw.list_date === "string" && isIsoDate(raw.list_date)
        ? raw.list_date
        : null;
    const listedEin =
      typeof raw.listed_ein === "string" && US_EIN.test(raw.listed_ein)
        ? raw.listed_ein
        : null;
    return {
      registry_name: "IRS",
      country: "US",
      on_list: raw.on_list,
      list_date: listDate,
      listed_name: optionalText(
        raw.listed_name,
        LIMITS.text,
        "registry_lookup_result",
        errors,
      ),
      listed_tax_id: listedEin,
    };
  }

  return null;
}

/**
 * Check and normalize a record. Every field is optional.
 * @param input - Raw record, from the form, a decrypted payload or a backup
 * @returns The record and the names of fields that were not valid
 */
export function parseGiftRecord(input: unknown): {
  record: GiftRecordV1 | null;
  errors: string[];
} {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { record: null, errors: ["record"] };
  }
  const raw = input as Record<string, unknown>;
  if (raw.schema_version !== RECORD_SCHEMA_VERSION) {
    return { record: null, errors: ["schema_version"] };
  }

  const rawCountry = optionalText(
    raw.charity_country,
    2,
    "charity_country",
    errors,
  );
  const countryUpper = rawCountry ? rawCountry.toUpperCase() : null;
  if (countryUpper !== null && !COUNTRY.test(countryUpper)) {
    errors.push("charity_country");
  }
  const validCountry =
    countryUpper && COUNTRY.test(countryUpper) ? countryUpper : null;

  const rawTaxId = optionalText(
    raw.charity_tax_id ?? raw.charity_ein,
    LIMITS.taxId,
    "charity_tax_id",
    errors,
  );
  let taxId: string | null = null;
  if (rawTaxId !== null) {
    if (validCountry === "US") {
      const stripped = rawTaxId.replace(/[\s-]+/g, "");
      if (!US_EIN.test(stripped)) {
        errors.push("charity_tax_id");
      } else {
        taxId = stripped;
      }
    } else if (!GENERIC_TAX_ID.test(rawTaxId)) {
      errors.push("charity_tax_id");
    } else {
      taxId = rawTaxId;
    }
  }

  const currency = optionalText(raw.currency, 3, "currency", errors);
  const currencyUpper = currency ? currency.toUpperCase() : null;
  if (currencyUpper !== null && !CURRENCY.test(currencyUpper)) {
    errors.push("currency");
  }

  const date = optionalText(raw.donated_at, 10, "donated_at", errors);
  if (date !== null && !isIsoDate(date)) errors.push("donated_at");

  const amount = optionalMinor(raw.amount_minor, "amount_minor", errors);
  const deductible = optionalMinor(
    raw.deductible_amount_minor,
    "deductible_amount_minor",
    errors,
  );

  const record: GiftRecordV1 = {
    schema_version: RECORD_SCHEMA_VERSION,
    charity_name: optionalText(
      raw.charity_name,
      LIMITS.text,
      "charity_name",
      errors,
    ),
    charity_country: validCountry,
    charity_tax_id: taxId,
    amount_minor: amount,
    deductible_amount_minor: deductible,
    currency:
      currencyUpper && CURRENCY.test(currencyUpper) ? currencyUpper : null,
    donated_at: date && isIsoDate(date) ? date : null,
    goods_or_services_provided: optionalBoolean(
      raw.goods_or_services_provided,
      "goods_or_services_provided",
      errors,
    ),
    is_recurring: optionalBoolean(raw.is_recurring, "is_recurring", errors),
    vendor_platform: optionalText(
      raw.vendor_platform,
      LIMITS.text,
      "vendor_platform",
      errors,
    ),
    external_receipt_ref: optionalText(
      raw.external_receipt_ref,
      LIMITS.ref,
      "external_receipt_ref",
      errors,
    ),
    registry_lookup_result: optionalRegistryResult(
      raw.registry_lookup_result,
      raw.irs_list_result,
      errors,
    ),
    notes: optionalText(raw.notes, LIMITS.notes, "notes", errors),
  };
  return { record, errors: [...new Set(errors)] };
}

/**
 * Check a record, throwing when any field is not valid
 * @param input - Raw record
 * @returns The normalized record
 * @throws PrivateGivingError record_invalid
 */
export function requireGiftRecord(input: unknown): GiftRecordV1 {
  const { record, errors } = parseGiftRecord(input);
  if (!record || errors.length > 0) {
    throw new PrivateGivingError("record_invalid");
  }
  return record;
}

/**
 * Serialize a record without empty fields
 * @param record - Record to serialize
 * @returns Compact JSON
 */
export function serializeRecord(record: GiftRecordV1): string {
  const compact: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== null && value !== undefined) compact[key] = value;
  }
  return JSON.stringify(compact);
}

/**
 * Parse a money amount typed by the donor into minor units
 * @param text - For example "1,250.50" or "50"
 * @returns Minor units, or null when blank or not an amount
 */
export function parseMoneyInput(text: string): number | null {
  const cleaned = text.replace(/[\s,]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, fraction = ""] = cleaned.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) && minor <= LIMITS.maxMinor ? minor : null;
}

/**
 * Format minor units for an input field
 * @param minor - Amount in minor units
 * @returns For example "1250.50", or "" when null
 */
export function formatMinorForInput(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return "";
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/**
 * Format a tax ID / registration number for display
 * @param taxId - Tax ID or charity registration number
 * @param country - ISO 3166-1 alpha-2 country code, if known
 * @returns Formatted US EIN ("12-3456789") when US or unset 9-digit value; otherwise verbatim
 */
export function formatTaxId(
  taxId: string | null | undefined,
  country?: string | null,
): string {
  if (!taxId) return "";
  const isUs = !country || country.toUpperCase() === "US";
  if (isUs && US_EIN.test(taxId)) {
    return `${taxId.slice(0, 2)}-${taxId.slice(2)}`;
  }
  return taxId;
}
