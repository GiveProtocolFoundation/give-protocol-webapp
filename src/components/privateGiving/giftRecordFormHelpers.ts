/**
 * Pure state conversion and label helpers for GiftRecordForm.
 * @module components/privateGiving/giftRecordFormHelpers
 */

import type { PrefilledField } from "@/lib/privateGiving/receipt/receiptExtract";
import {
  formatMinorForInput,
  formatTaxId,
  parseGiftRecord,
  parseMoneyInput,
  RECORD_SCHEMA_VERSION,
  type GiftRecordV1,
} from "@/lib/privateGiving/recordSchema";

/** Supported currency codes offered in the dropdown */
export const CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "MXN",
  "JPY",
  "INR",
  "CHF",
];

/** Text form state; converted to a record on save */
export interface FormState {
  charity_name: string;
  charity_country: string;
  charity_tax_id: string;
  amount: string;
  deductible: string;
  currency: string;
  donated_at: string;
  goods: "" | "yes" | "no";
  recurring: "" | "yes" | "no";
  vendor_platform: string;
  external_receipt_ref: string;
  notes: string;
  registry: GiftRecordV1["registry_lookup_result"];
}

/** Localized country dropdown option */
export interface CountryOption {
  code: string;
  label: string;
}

/** Lookup eligibility derived from country, tax ID, and charity name */
export interface LookupReadiness {
  normalizedTaxId: string;
  isUs: boolean;
  hasLookupTaxId: boolean;
  canLookup: boolean;
}

/** Translation helper signature */
export type TranslateFn = (
  key: string,
  options?: Record<string, unknown>,
) => string;

/**
 * Convert an optional boolean into select tri-state text
 * @param value - Boolean field value
 * @returns "yes", "no", or ""
 */
export function booleanToTriState(
  value: boolean | null | undefined,
): "" | "yes" | "no" {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "";
}

/**
 * Convert select tri-state text into an optional boolean
 * @param value - Form select value
 * @returns true, false, or null
 */
export function triStateToBoolean(value: string): boolean | null {
  if (value === "yes") return true;
  if (value === "no") return false;
  return null;
}

/**
 * Build text form state from a stored or draft record
 * @param record - Record to edit
 * @param defaultCountry - Default country for a blank manual entry
 * @returns Text fields for the form
 */
export function toForm(
  record: GiftRecordV1,
  defaultCountry: string,
): FormState {
  const country = record.charity_country ?? defaultCountry;
  return {
    charity_name: record.charity_name ?? "",
    charity_country: country,
    charity_tax_id: formatTaxId(record.charity_tax_id, country),
    amount: formatMinorForInput(record.amount_minor),
    deductible: formatMinorForInput(record.deductible_amount_minor),
    currency: record.currency ?? "",
    donated_at: record.donated_at ?? "",
    goods: booleanToTriState(record.goods_or_services_provided),
    recurring: booleanToTriState(record.is_recurring),
    vendor_platform: record.vendor_platform ?? "",
    external_receipt_ref: record.external_receipt_ref ?? "",
    notes: record.notes ?? "",
    registry: record.registry_lookup_result ?? null,
  };
}

/**
 * Convert text form state into a validated gift record
 * @param form - Current form state
 * @returns Parsed record and invalid field names
 */
export function fromForm(form: FormState): {
  record: GiftRecordV1 | null;
  errors: string[];
} {
  const amount = form.amount.trim() ? parseMoneyInput(form.amount) : null;
  const deductible = form.deductible.trim()
    ? parseMoneyInput(form.deductible)
    : null;
  const extra: string[] = [];
  if (form.amount.trim() && amount === null) extra.push("amount_minor");
  if (form.deductible.trim() && deductible === null) {
    extra.push("deductible_amount_minor");
  }
  const parsed = parseGiftRecord({
    schema_version: RECORD_SCHEMA_VERSION,
    charity_name: form.charity_name,
    charity_country: form.charity_country || null,
    charity_tax_id: form.charity_tax_id,
    amount_minor: amount,
    deductible_amount_minor: deductible,
    currency: form.currency || (amount !== null ? "USD" : null),
    donated_at: form.donated_at,
    goods_or_services_provided: triStateToBoolean(form.goods),
    is_recurring: triStateToBoolean(form.recurring),
    vendor_platform: form.vendor_platform,
    external_receipt_ref: form.external_receipt_ref,
    notes: form.notes,
    registry_lookup_result: form.registry,
  });
  return { record: parsed.record, errors: [...parsed.errors, ...extra] };
}

/**
 * Compute whether the registry lookup button can run for current form values
 * @param country - Two-letter ISO country code
 * @param taxId - Raw tax ID input
 * @param charityName - Raw charity name input
 * @param hasRegistry - Whether the country has a published registry
 * @returns Normalized tax ID and lookup flags
 */
export function getLookupReadiness(
  country: string,
  taxId: string,
  charityName: string,
  hasRegistry: boolean,
): LookupReadiness {
  const normalizedTaxId = taxId.toUpperCase().replace(/[\s-]+/g, "");
  const isUs = country === "US";
  const hasLookupTaxId = isUs
    ? /^\d{9}$/.test(normalizedTaxId)
    : normalizedTaxId.length >= 2;
  const canLookup =
    hasRegistry && (hasLookupTaxId || charityName.trim().length >= 3);
  return { normalizedTaxId, isUs, hasLookupTaxId, canLookup };
}

/**
 * Choose the heading for the add/edit/receipt form
 * @param translate - i18n translator function
 * @param hasExisting - True when editing an existing record
 * @param fromReceipt - True when pre-filled from a receipt file
 * @returns Localized section title
 */
export function resolveFormTitle(
  translate: TranslateFn,
  hasExisting: boolean,
  fromReceipt: boolean,
): string {
  if (hasExisting) return translate("privateGiving.form.editTitle");
  if (fromReceipt) return translate("privateGiving.form.receiptTitle");
  return translate("privateGiving.form.addTitle");
}

/**
 * Choose the label for the published charity registry lookup button
 * @param translate - i18n translator function
 * @param lookupBusy - True while a lookup request is in flight
 * @param isUs - True when country is US
 * @param registryName - Published registry display name, if available
 * @returns Localized button text
 */
export function resolveLookupLabel(
  translate: TranslateFn,
  lookupBusy: boolean,
  isUs: boolean,
  registryName: string | null,
): string {
  if (lookupBusy) return translate("privateGiving.irs.looking");
  if (isUs || !registryName) return translate("privateGiving.irs.lookup");
  return translate("privateGiving.registry.lookupNamed", {
    registry: registryName,
  });
}

const PREFILLED_TO_FORM_KEY: Readonly<
  Array<[PrefilledField, keyof Omit<FormState, "registry" | "notes">]>
> = [
  ["charity_name", "charity_name"],
  ["charity_country", "charity_country"],
  ["charity_tax_id", "charity_tax_id"],
  ["amount_minor", "amount"],
  ["deductible_amount_minor", "deductible"],
  ["currency", "currency"],
  ["donated_at", "donated_at"],
  ["goods_or_services_provided", "goods"],
  ["is_recurring", "recurring"],
  ["vendor_platform", "vendor_platform"],
  ["external_receipt_ref", "external_receipt_ref"],
];

/**
 * Merge untrusted Jev draft suggestions into empty fields of the current form
 * without overwriting fields already filled or edited by the donor.
 * @param currentForm - Current text form state
 * @param suggested - Validated draft record from Jev
 * @param suggestedFields - Fields suggested by Jev
 * @returns Updated form state and the subset of fields actually populated
 */
export function mergeBlankFormSuggestions(
  currentForm: FormState,
  suggested: GiftRecordV1,
  suggestedFields: Set<PrefilledField>,
): { nextForm: FormState; appliedFields: PrefilledField[] } {
  const incoming = toForm(
    suggested,
    currentForm.charity_country || suggested.charity_country || "",
  );
  const nextForm: FormState = { ...currentForm };
  const appliedFields: PrefilledField[] = [];

  for (const [prefilledField, formKey] of PREFILLED_TO_FORM_KEY) {
    if (!suggestedFields.has(prefilledField)) continue;
    if (nextForm[formKey].trim() !== "") continue;
    if (
      (formKey === "amount" || formKey === "deductible") &&
      currentForm.currency.trim() !== "" &&
      currentForm.currency !== incoming.currency
    ) {
      continue;
    }
    if (
      formKey === "charity_tax_id" &&
      currentForm.charity_country.trim() !== "" &&
      currentForm.charity_country !== incoming.charity_country
    ) {
      continue;
    }
    const candidateValue = incoming[formKey];
    if (!candidateValue || candidateValue.trim() === "") continue;
    if (formKey === "goods" || formKey === "recurring") {
      nextForm[formKey] = incoming[formKey];
    } else {
      nextForm[formKey] = candidateValue;
    }
    appliedFields.push(prefilledField);
  }

  return { nextForm, appliedFields };
}
