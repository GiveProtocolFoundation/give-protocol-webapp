/**
 * Presentational subcomponents for GiftRecordForm.
 * Split out to keep form state management, rendering depth, and cyclomatic
 * complexity manageable.
 * @module components/privateGiving/GiftRecordFormParts
 */

import React from "react";
import { AlertTriangle, Info, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type {
  CharityLookupResult,
  PublishedRegistryInfo,
} from "@/lib/privateGiving/charityLookup";
import type { PrivateGivingErrorCode } from "@/lib/privateGiving/errors";
import {
  formatTaxId,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import type {
  PrefilledField,
  ReceiptFindings,
} from "@/lib/privateGiving/receipt/receiptExtract";
import { formatIsoDate, formatMoney, inputClass, labelClass } from "./format";
import {
  CURRENCIES,
  type CountryOption,
  type FormState,
  type TranslateFn,
} from "./giftRecordFormHelpers";
import { ErrorMessage } from "./shared";

interface FieldErrorProps {
  name: string;
  invalid: string[];
  isUs: boolean;
  t: TranslateFn;
}

/** Inline validation message for a single gift record field */
export const FieldError: React.FC<FieldErrorProps> = ({
  name,
  invalid,
  isUs,
  t,
}) => {
  if (!invalid.includes(name)) return null;
  const key =
    name === "charity_tax_id" && isUs
      ? "privateGiving.form.invalid.charity_tax_id_us"
      : `privateGiving.form.invalid.${name}`;
  return (
    <p className="mt-1 text-xs text-red-700 dark:text-red-400">{t(key)}</p>
  );
};

interface ReceiptFindingsBannersProps {
  findings?: ReceiptFindings | null;
  fromReceipt: boolean;
  receiptKind?: "pdf" | "email" | "text" | "image" | null;
  prefilled?: Set<PrefilledField>;
  t: TranslateFn;
}

/** Informational banners summarizing what was read from a receipt file */
export const ReceiptFindingsBanners: React.FC<ReceiptFindingsBannersProps> = ({
  findings,
  fromReceipt,
  receiptKind,
  prefilled,
  t,
}) => {
  const showUnreadable = Boolean(fromReceipt && findings && !findings.readable);
  const showReadable = Boolean(fromReceipt && findings?.readable);
  const unreadableKey =
    receiptKind === "image"
      ? "privateGiving.form.imageNotRead"
      : "privateGiving.form.notReadable";
  const readableKey =
    prefilled && prefilled.size > 0
      ? "privateGiving.form.checkHighlighted"
      : "privateGiving.form.nothingFound";

  return (
    <>
      {findings?.isGiveProtocolReceipt && (
        <p className="flex gap-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3 text-sm text-blue-900 dark:text-blue-100 mb-4">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          {t("privateGiving.form.giveProtocolReceipt")}
        </p>
      )}
      {showUnreadable && (
        <p className="flex gap-2 rounded-lg bg-gray-100 dark:bg-gray-900 p-3 text-sm text-gray-800 dark:text-gray-200 mb-4">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          {t(unreadableKey)}
        </p>
      )}
      {showReadable && (
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          {t(readableKey)}
        </p>
      )}
      {findings?.intermediary && (
        <p className="flex gap-2 rounded-lg bg-gray-100 dark:bg-gray-900 p-3 text-sm text-gray-800 dark:text-gray-200 mb-4">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          {t("privateGiving.form.intermediary", {
            name: findings.intermediary,
          })}
        </p>
      )}
    </>
  );
};

interface RegistryMatchListProps {
  lookup: CharityLookupResult;
  country: string;
  onChooseMatch: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** Candidate matches returned from a published charity registry name search */
export const RegistryMatchList: React.FC<RegistryMatchListProps> = ({
  lookup,
  country,
  onChooseMatch,
  t,
}) => (
  <ul className="mt-2 space-y-1" aria-live="polite">
    {lookup.matches.map((match, index) => (
      <li
        key={match.tax_id}
        className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200"
      >
        <span>
          {match.name} · {formatTaxId(match.tax_id, country)}
          {match.city ? ` · ${match.city}` : ""}
          {match.state ? `, ${match.state}` : ""}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-index={index}
          onClick={onChooseMatch}
        >
          {t("privateGiving.irs.use")}
        </Button>
      </li>
    ))}
  </ul>
);

interface SavedRegistryNoticeProps {
  registry: NonNullable<GiftRecordV1["registry_lookup_result"]>;
  language: string;
  onClear: () => void;
  t: TranslateFn;
}

/** Format the saved registry lookup result as a dated factual label */
function formatSavedRegistryText(
  registry: NonNullable<GiftRecordV1["registry_lookup_result"]>,
  language: string,
  translate: TranslateFn,
): string {
  if (!registry.on_list) {
    return translate("privateGiving.registry.notFound", {
      registry: registry.registry_name,
    });
  }
  if (registry.list_date) {
    return translate("privateGiving.registry.onList", {
      registry: registry.registry_name,
      date: formatIsoDate(registry.list_date, language),
    });
  }
  return translate("privateGiving.registry.onListUndated", {
    registry: registry.registry_name,
  });
}

/** Displays the saved registry lookup snapshot with a clear button */
export const SavedRegistryNotice: React.FC<SavedRegistryNoticeProps> = ({
  registry,
  language,
  onClear,
  t,
}) => {
  const statusText = formatSavedRegistryText(registry, language, t);
  const nameSuffix = registry.listed_name ? ` (${registry.listed_name})` : "";
  return (
    <p className="mt-2 text-sm text-gray-800 dark:text-gray-200">
      {statusText}
      {nameSuffix}{" "}
      <button
        type="button"
        className="text-blue-600 dark:text-blue-400 underline text-xs"
        onClick={onClear}
      >
        {t("privateGiving.irs.clear")}
      </button>
    </p>
  );
};

interface RegistryLookupBlockProps {
  country: string;
  selectedCountryLabel: string;
  publishedRegistry: PublishedRegistryInfo | null;
  lookup: CharityLookupResult | null;
  lookupBusy: boolean;
  canLookup: boolean;
  hasLookupTaxId: boolean;
  lookupLabel: string;
  registry: GiftRecordV1["registry_lookup_result"];
  language: string;
  onRunLookup: () => void;
  onChooseMatch: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onClearRegistry: () => void;
  t: TranslateFn;
}

/** Renders the lookup action button and status messages for charity registries */
export const RegistryLookupBlock: React.FC<RegistryLookupBlockProps> = ({
  country,
  selectedCountryLabel,
  publishedRegistry,
  lookup,
  lookupBusy,
  canLookup,
  hasLookupTaxId,
  lookupLabel,
  registry,
  language,
  onRunLookup,
  onChooseMatch,
  onClearRegistry,
  t,
}) => {
  const showUnavailable = Boolean(lookup && !lookup.registry_available);
  const showNotFound = Boolean(
    lookup?.registry_available && !lookup.found && !registry,
  );
  const showMatches = Boolean(
    lookup?.registry_available && lookup.found && !hasLookupTaxId,
  );
  const notFoundRegistry =
    lookup?.registry_name ?? publishedRegistry?.registryName ?? "";

  return (
    <>
      <div className="flex items-end">
        {publishedRegistry && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Search className="h-4 w-4" />}
            onClick={onRunLookup}
            disabled={lookupBusy || !canLookup}
          >
            {lookupLabel}
          </Button>
        )}
        {!publishedRegistry && country && (
          <p className="text-xs text-gray-600 dark:text-gray-400 pb-2">
            {t("privateGiving.registry.unavailable", {
              country: selectedCountryLabel,
            })}
          </p>
        )}
      </div>
      <div className="sm:col-span-2 -mt-2">
        {!country && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t("privateGiving.registry.selectCountryPrompt")}
          </p>
        )}
        {country && publishedRegistry && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t("privateGiving.irs.privacy")}
          </p>
        )}
        {lookup?.is_dev_sample && (
          <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
            {t("privateGiving.registry.devSampleNote")}
          </p>
        )}
        {showUnavailable && (
          <p
            className="mt-2 text-sm text-gray-700 dark:text-gray-300"
            aria-live="polite"
          >
            {t("privateGiving.registry.unavailable", {
              country: selectedCountryLabel,
            })}
          </p>
        )}
        {showNotFound && (
          <p
            className="mt-2 text-sm text-gray-700 dark:text-gray-300"
            aria-live="polite"
          >
            {t("privateGiving.registry.notFound", {
              registry: notFoundRegistry,
            })}
          </p>
        )}
        {showMatches && lookup && (
          <RegistryMatchList
            lookup={lookup}
            country={country}
            onChooseMatch={onChooseMatch}
            t={t}
          />
        )}
        {registry && (
          <SavedRegistryNotice
            registry={registry}
            language={language}
            onClear={onClearRegistry}
            t={t}
          />
        )}
      </div>
    </>
  );
};

interface AmountCandidateChipsProps {
  findings?: ReceiptFindings | null;
  language: string;
  onPickAmount: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** Quick-pick buttons for candidate amounts found on a receipt */
export const AmountCandidateChips: React.FC<AmountCandidateChipsProps> = ({
  findings,
  language,
  onPickAmount,
  t,
}) => {
  if (!findings || findings.amounts.length <= 1) return null;
  return (
    <div className="sm:col-span-2 -mt-2">
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
        {t("privateGiving.form.amountsFound")}
      </p>
      <div className="flex flex-wrap gap-2">
        {findings.amounts.slice(0, 8).map((candidate) => (
          <button
            key={`${candidate.minor}-${candidate.line}`}
            type="button"
            data-minor={candidate.minor}
            data-currency={candidate.currency}
            onClick={onPickAmount}
            title={candidate.line}
            className="rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-xs text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            {formatMoney(candidate.minor, candidate.currency, language)}
          </button>
        ))}
      </div>
    </div>
  );
};

interface DateCandidateChipsProps {
  findings?: ReceiptFindings | null;
  language: string;
  onPickDate: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** Quick-pick buttons for candidate dates found on a receipt */
export const DateCandidateChips: React.FC<DateCandidateChipsProps> = ({
  findings,
  language,
  onPickDate,
  t,
}) => {
  if (!findings || findings.dates.length <= 1) return null;
  const uniqueDates = [
    ...new Set(findings.dates.map((candidate) => candidate.iso)),
  ].slice(0, 8);
  return (
    <div className="sm:col-span-2 -mt-2">
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
        {t("privateGiving.form.datesFound")}
      </p>
      <div className="flex flex-wrap gap-2">
        {uniqueDates.map((iso) => (
          <button
            key={iso}
            type="button"
            data-iso={iso}
            onClick={onPickDate}
            className="rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-xs text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
          >
            {formatIsoDate(iso, language)}
          </button>
        ))}
      </div>
    </div>
  );
};

interface GiftRecordFieldsGridProps {
  form: FormState;
  countryOptions: CountryOption[];
  selectedCountryLabel: string;
  publishedRegistry: PublishedRegistryInfo | null;
  findings?: ReceiptFindings | null;
  invalid: string[];
  isUs: boolean;
  hasLookupTaxId: boolean;
  canLookup: boolean;
  lookup: CharityLookupResult | null;
  lookupBusy: boolean;
  lookupLabel: string;
  language: string;
  highlight: (field: PrefilledField, formField: keyof FormState) => string;
  onField: (
    event: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) => void;
  onRunLookup: () => void;
  onChooseMatch: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onClearRegistry: () => void;
  onPickAmount: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onPickDate: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** Two-column grid of all editable gift record inputs */
export const GiftRecordFieldsGrid: React.FC<GiftRecordFieldsGridProps> = ({
  form,
  countryOptions,
  selectedCountryLabel,
  publishedRegistry,
  findings,
  invalid,
  isUs,
  hasLookupTaxId,
  canLookup,
  lookup,
  lookupBusy,
  lookupLabel,
  language,
  highlight,
  onField,
  onRunLookup,
  onChooseMatch,
  onClearRegistry,
  onPickAmount,
  onPickDate,
  t,
}) => {
  const currencyOptions = [
    ...new Set([...CURRENCIES, form.currency].filter(Boolean)),
  ];
  const taxIdPlaceholder = isUs
    ? t("privateGiving.form.taxIdPlaceholderUs")
    : t("privateGiving.form.taxIdPlaceholder");

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="pg-charity-name" className={labelClass}>
          {t("privateGiving.form.charityName")}
        </label>
        <input
          id="pg-charity-name"
          name="charity_name"
          className={`${inputClass} ${highlight("charity_name", "charity_name")}`}
          value={form.charity_name}
          onChange={onField}
          maxLength={200}
        />
      </div>
      <div>
        <label htmlFor="pg-country" className={labelClass}>
          {t("privateGiving.form.country")}
        </label>
        <select
          id="pg-country"
          name="charity_country"
          className={`${inputClass} ${highlight("charity_country", "charity_country")}`}
          value={form.charity_country}
          onChange={onField}
        >
          <option value="">{t("privateGiving.form.countryUnset")}</option>
          {countryOptions.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="pg-tax-id" className={labelClass}>
          {t("privateGiving.form.taxId")}
        </label>
        <input
          id="pg-tax-id"
          name="charity_tax_id"
          className={`${inputClass} ${highlight("charity_tax_id", "charity_tax_id")}`}
          value={form.charity_tax_id}
          onChange={onField}
          inputMode={isUs ? "numeric" : "text"}
          placeholder={taxIdPlaceholder}
          maxLength={40}
        />
        <FieldError name="charity_tax_id" invalid={invalid} isUs={isUs} t={t} />
      </div>
      <RegistryLookupBlock
        country={form.charity_country}
        selectedCountryLabel={selectedCountryLabel}
        publishedRegistry={publishedRegistry}
        lookup={lookup}
        lookupBusy={lookupBusy}
        canLookup={canLookup}
        hasLookupTaxId={hasLookupTaxId}
        lookupLabel={lookupLabel}
        registry={form.registry}
        language={language}
        onRunLookup={onRunLookup}
        onChooseMatch={onChooseMatch}
        onClearRegistry={onClearRegistry}
        t={t}
      />
      <div>
        <label htmlFor="pg-amount" className={labelClass}>
          {t("privateGiving.form.amount")}
        </label>
        <input
          id="pg-amount"
          name="amount"
          className={`${inputClass} ${highlight("amount_minor", "amount")}`}
          value={form.amount}
          onChange={onField}
          inputMode="decimal"
          placeholder="0.00"
        />
        <FieldError name="amount_minor" invalid={invalid} isUs={isUs} t={t} />
      </div>
      <div>
        <label htmlFor="pg-currency" className={labelClass}>
          {t("privateGiving.form.currency")}
        </label>
        <select
          id="pg-currency"
          name="currency"
          className={`${inputClass} ${highlight("currency", "currency")}`}
          value={form.currency}
          onChange={onField}
        >
          <option value="">{t("privateGiving.form.notSet")}</option>
          {currencyOptions.map((currency) => (
            <option key={currency} value={currency}>
              {currency}
            </option>
          ))}
        </select>
        <FieldError name="currency" invalid={invalid} isUs={isUs} t={t} />
      </div>
      <AmountCandidateChips
        findings={findings}
        language={language}
        onPickAmount={onPickAmount}
        t={t}
      />
      <div>
        <label htmlFor="pg-deductible" className={labelClass}>
          {t("privateGiving.form.deductible")}
        </label>
        <input
          id="pg-deductible"
          name="deductible"
          className={`${inputClass} ${highlight("deductible_amount_minor", "deductible")}`}
          value={form.deductible}
          onChange={onField}
          inputMode="decimal"
          placeholder="0.00"
        />
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {t("privateGiving.form.deductibleHelp")}
        </p>
        <FieldError
          name="deductible_amount_minor"
          invalid={invalid}
          isUs={isUs}
          t={t}
        />
      </div>
      <div>
        <label htmlFor="pg-date" className={labelClass}>
          {t("privateGiving.form.date")}
        </label>
        <input
          id="pg-date"
          name="donated_at"
          type="date"
          className={`${inputClass} ${highlight("donated_at", "donated_at")}`}
          value={form.donated_at}
          onChange={onField}
        />
        <FieldError name="donated_at" invalid={invalid} isUs={isUs} t={t} />
      </div>
      <DateCandidateChips
        findings={findings}
        language={language}
        onPickDate={onPickDate}
        t={t}
      />
      <div>
        <label htmlFor="pg-goods" className={labelClass}>
          {t("privateGiving.form.goods")}
        </label>
        <select
          id="pg-goods"
          name="goods"
          className={`${inputClass} ${highlight("goods_or_services_provided", "goods")}`}
          value={form.goods}
          onChange={onField}
        >
          <option value="">{t("privateGiving.form.notSet")}</option>
          <option value="no">{t("privateGiving.form.goodsNo")}</option>
          <option value="yes">{t("privateGiving.form.goodsYes")}</option>
        </select>
        {findings?.mentionsGoodsOrServices && (
          <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
            {t("privateGiving.form.goodsMentioned")}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="pg-recurring" className={labelClass}>
          {t("privateGiving.form.recurring")}
        </label>
        <select
          id="pg-recurring"
          name="recurring"
          className={`${inputClass} ${highlight("is_recurring", "recurring")}`}
          value={form.recurring}
          onChange={onField}
        >
          <option value="">{t("privateGiving.form.notSet")}</option>
          <option value="no">{t("privateGiving.form.oneTime")}</option>
          <option value="yes">{t("privateGiving.form.recurringYes")}</option>
        </select>
      </div>
      <div>
        <label htmlFor="pg-platform" className={labelClass}>
          {t("privateGiving.form.platform")}
        </label>
        <input
          id="pg-platform"
          name="vendor_platform"
          className={`${inputClass} ${highlight("vendor_platform", "vendor_platform")}`}
          value={form.vendor_platform}
          onChange={onField}
          maxLength={200}
        />
      </div>
      <div>
        <label htmlFor="pg-ref" className={labelClass}>
          {t("privateGiving.form.reference")}
        </label>
        <input
          id="pg-ref"
          name="external_receipt_ref"
          className={`${inputClass} ${highlight("external_receipt_ref", "external_receipt_ref")}`}
          value={form.external_receipt_ref}
          onChange={onField}
          maxLength={100}
        />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor="pg-notes" className={labelClass}>
          {t("privateGiving.form.notes")}
        </label>
        <textarea
          id="pg-notes"
          name="notes"
          rows={3}
          className={inputClass}
          value={form.notes}
          onChange={onField}
          maxLength={2000}
        />
      </div>
    </div>
  );
};

interface GiftRecordFormFooterProps {
  possibleDuplicate: boolean;
  fromReceipt: boolean;
  existing?: StoredGiftRecord;
  busy: boolean;
  error: PrivateGivingErrorCode | null;
  onSaveAnother: () => void;
  onCancel: () => void;
  t: TranslateFn;
}

/** Duplicate warning, privacy note, submit/cancel actions, and error output */
export const GiftRecordFormFooter: React.FC<GiftRecordFormFooterProps> = ({
  possibleDuplicate,
  fromReceipt,
  existing,
  busy,
  error,
  onSaveAnother,
  onCancel,
  t,
}) => {
  const showAddAnother = fromReceipt && !existing;
  const saveLabel = busy
    ? t("privateGiving.form.saving")
    : t("privateGiving.form.save");
  const cancelLabel = showAddAnother
    ? t("privateGiving.form.doneWithReceipt")
    : t("common.cancel");

  return (
    <>
      {possibleDuplicate && (
        <p
          className="mt-4 flex gap-2 text-sm text-amber-800 dark:text-amber-300"
          role="status"
        >
          <AlertTriangle
            className="h-4 w-4 mt-0.5 flex-shrink-0"
            aria-hidden="true"
          />
          {t("privateGiving.form.possibleDuplicate")}
        </p>
      )}
      {fromReceipt && (
        <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
          {t("privateGiving.form.fileNotKept")}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {saveLabel}
        </Button>
        {showAddAnother && (
          <Button
            type="button"
            variant="secondary"
            onClick={onSaveAnother}
            disabled={busy}
          >
            {t("privateGiving.form.saveAndAddAnother")}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={onCancel}
          disabled={busy}
        >
          {cancelLabel}
        </Button>
      </div>
      <ErrorMessage code={error} />
    </>
  );
};
