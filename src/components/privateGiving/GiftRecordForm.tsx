/**
 * Form to add or edit a private giving record. Every field is optional and
 * editable; fields filled in from a receipt are highlighted for checking.
 * Supports multi-country organizations with country-specific published charity
 * registry lookups (IRS for US, CRA for Canada, Charity Commission for GB, SAT
 * for Mexico).
 * @module components/privateGiving/GiftRecordForm
 */

import React, { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Info, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useCountries } from "@/hooks/useCountries";
import { useTranslation } from "@/hooks/useTranslation";
import { matchesExisting } from "@/lib/privateGiving/analysis";
import {
  getPublishedRegistry,
  lookupCharityRegistry,
  type CharityLookupResult,
  type RegistryMatch,
} from "@/lib/privateGiving/charityLookup";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  formatMinorForInput,
  formatTaxId,
  parseGiftRecord,
  parseMoneyInput,
  RECORD_SCHEMA_VERSION,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import type {
  PrefilledField,
  ReceiptFindings,
} from "@/lib/privateGiving/receipt/receiptExtract";
import { formatIsoDate, formatMoney, inputClass, labelClass } from "./format";
import { ErrorMessage, Section } from "./shared";

const CURRENCIES = [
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
const LAST_COUNTRY_STORAGE_KEY = "gp-private-giving-last-country";

/**
 * Returns a country's name in the app language, falling back to the English name.
 */
function getCountryLabel(
  code: string,
  fallback: string,
  language: string,
): string {
  try {
    const name = new Intl.DisplayNames([language], { type: "region" }).of(code);
    return name !== undefined && name !== code ? name : fallback;
  } catch {
    return fallback;
  }
}

/** Read the donor's last chosen country for new manual entries */
function readLastCountry(): string {
  try {
    const saved = localStorage.getItem(LAST_COUNTRY_STORAGE_KEY);
    return saved && /^[A-Z]{2}$/.test(saved) ? saved : "";
  } catch {
    return "";
  }
}

/** Persist the donor's last chosen country for new manual entries */
function saveLastCountry(country: string): void {
  try {
    if (country && /^[A-Z]{2}$/.test(country)) {
      localStorage.setItem(LAST_COUNTRY_STORAGE_KEY, country);
    }
  } catch {
    // Non-fatal
  }
}

interface Props {
  initial: GiftRecordV1;
  prefilled?: Set<PrefilledField>;
  findings?: ReceiptFindings | null;
  receiptKind?: "pdf" | "email" | "text" | "image" | null;
  existing?: StoredGiftRecord;
  records: StoredGiftRecord[];
  onSave: (data: GiftRecordV1, addAnother: boolean) => Promise<void>;
  onCancel: () => void;
}

/** Text form state; converted to a record on save */
interface FormState {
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

/**
 * Form state from a record
 * @param record - Record to edit
 * @param defaultCountry - Default country for a blank manual entry
 * @returns Text fields
 */
function toForm(record: GiftRecordV1, defaultCountry: string): FormState {
  const tri = (v: boolean | null | undefined): "" | "yes" | "no" =>
    v === true ? "yes" : v === false ? "no" : "";
  const country = record.charity_country ?? defaultCountry;
  return {
    charity_name: record.charity_name ?? "",
    charity_country: country,
    charity_tax_id: formatTaxId(record.charity_tax_id, country),
    amount: formatMinorForInput(record.amount_minor),
    deductible: formatMinorForInput(record.deductible_amount_minor),
    currency: record.currency ?? "",
    donated_at: record.donated_at ?? "",
    goods: tri(record.goods_or_services_provided),
    recurring: tri(record.is_recurring),
    vendor_platform: record.vendor_platform ?? "",
    external_receipt_ref: record.external_receipt_ref ?? "",
    notes: record.notes ?? "",
    registry: record.registry_lookup_result ?? null,
  };
}

/**
 * Record from form state
 * @param form - Text fields
 * @returns The record and the fields that are not valid
 */
function fromForm(form: FormState): {
  record: GiftRecordV1 | null;
  errors: string[];
} {
  const fromTri = (v: string) =>
    v === "yes" ? true : v === "no" ? false : null;
  const amount = form.amount.trim() ? parseMoneyInput(form.amount) : null;
  const deductible = form.deductible.trim()
    ? parseMoneyInput(form.deductible)
    : null;
  const extra: string[] = [];
  if (form.amount.trim() && amount === null) extra.push("amount_minor");
  if (form.deductible.trim() && deductible === null)
    extra.push("deductible_amount_minor");
  const parsed = parseGiftRecord({
    schema_version: RECORD_SCHEMA_VERSION,
    charity_name: form.charity_name,
    charity_country: form.charity_country || null,
    charity_tax_id: form.charity_tax_id,
    amount_minor: amount,
    deductible_amount_minor: deductible,
    currency: form.currency || (amount !== null ? "USD" : null),
    donated_at: form.donated_at,
    goods_or_services_provided: fromTri(form.goods),
    is_recurring: fromTri(form.recurring),
    vendor_platform: form.vendor_platform,
    external_receipt_ref: form.external_receipt_ref,
    notes: form.notes,
    registry_lookup_result: form.registry,
  });
  return { record: parsed.record, errors: [...parsed.errors, ...extra] };
}

/** Add or edit a record */
export const GiftRecordForm: React.FC<Props> = ({
  initial,
  prefilled,
  findings,
  receiptKind,
  existing,
  records,
  onSave,
  onCancel,
}) => {
  const { t, language } = useTranslation();
  const { countries } = useCountries();
  const fromReceipt = Boolean(receiptKind);
  const [form, setForm] = useState<FormState>(() =>
    toForm(initial, !existing && !fromReceipt ? readLastCountry() : ""),
  );
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);
  const [invalid, setInvalid] = useState<string[]>([]);
  const [lookup, setLookup] = useState<CharityLookupResult | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);

  const countryOptions = useMemo(
    () =>
      countries
        .map((entry) => ({
          code: entry.code,
          label: getCountryLabel(entry.code, entry.name, language),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, language)),
    [countries, language],
  );

  const selectedCountryLabel = useMemo(() => {
    if (!form.charity_country) return "";
    return (
      countryOptions.find((o) => o.code === form.charity_country)?.label ??
      form.charity_country
    );
  }, [countryOptions, form.charity_country]);

  const publishedRegistry = useMemo(
    () => getPublishedRegistry(form.charity_country),
    [form.charity_country],
  );

  const update = useCallback((field: keyof FormState, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setChecked((c) => new Set(c).add(field));
  }, []);

  const onField = useCallback(
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => {
      const name = e.target.name as keyof FormState;
      const value = e.target.value;
      if (name === "charity_country") {
        setLookup(null);
        setError(null);
        setForm((f) => ({ ...f, charity_country: value, registry: null }));
        setChecked((c) => new Set(c).add(name));
        saveLastCountry(value);
        return;
      }
      update(name, value);
    },
    [update],
  );

  const highlight = useCallback(
    (field: PrefilledField, formField: keyof FormState) =>
      prefilled?.has(field) && !checked.has(formField)
        ? "ring-2 ring-amber-400 dark:ring-amber-500"
        : "",
    [prefilled, checked],
  );

  const current = useMemo(() => fromForm(form).record, [form]);
  const possibleDuplicate = useMemo(
    () => (current ? matchesExisting(current, records, existing?.id) : false),
    [current, records, existing],
  );

  const pickAmount = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const { minor, currency } = e.currentTarget.dataset;
      update("amount", formatMinorForInput(Number(minor)));
      if (currency) update("currency", currency);
    },
    [update],
  );
  const pickDate = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      update("donated_at", e.currentTarget.dataset.iso ?? "");
    },
    [update],
  );

  const normalizedTaxId = form.charity_tax_id
    .toUpperCase()
    .replace(/[\s-]+/g, "");
  const isUs = form.charity_country === "US";
  const hasLookupTaxId = isUs
    ? /^\d{9}$/.test(normalizedTaxId)
    : normalizedTaxId.length >= 2;
  const canLookup =
    Boolean(publishedRegistry) &&
    (hasLookupTaxId || form.charity_name.trim().length >= 3);

  const runLookup = useCallback(async () => {
    if (!form.charity_country || !publishedRegistry) return;
    setLookupBusy(true);
    setError(null);
    try {
      const result = await lookupCharityRegistry({
        country: form.charity_country,
        taxId: hasLookupTaxId ? normalizedTaxId : undefined,
        name: form.charity_name,
      });
      setLookup(result);
      if (hasLookupTaxId && result.registry_available && result.registry_name) {
        const match = result.matches[0];
        setForm((f) => ({
          ...f,
          registry: {
            registry_name:
              result.registry_name ?? publishedRegistry.registryName,
            country: form.charity_country,
            on_list: result.found,
            list_date: match?.listed_as_of ?? result.list_date,
            listed_name: match?.name ?? null,
            listed_tax_id: match?.tax_id ?? null,
          },
        }));
      }
    } catch (err) {
      setError(toPrivateGivingError(err, "lookup_failed").code);
    } finally {
      setLookupBusy(false);
    }
  }, [
    form.charity_country,
    form.charity_name,
    hasLookupTaxId,
    normalizedTaxId,
    publishedRegistry,
  ]);

  const chooseMatch = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const match = lookup?.matches[Number(e.currentTarget.dataset.index)] as
        RegistryMatch | undefined;
      if (!match || !lookup) return;
      const registryName =
        lookup.registry_name ??
        publishedRegistry?.registryName ??
        form.charity_country;
      setForm((f) => ({
        ...f,
        charity_name: f.charity_name || match.name,
        charity_tax_id: formatTaxId(match.tax_id, f.charity_country),
        registry: {
          registry_name: registryName,
          country: f.charity_country,
          on_list: true,
          list_date: match.listed_as_of ?? lookup.list_date ?? null,
          listed_name: match.name,
          listed_tax_id: match.tax_id,
        },
      }));
      setLookup(null);
    },
    [form.charity_country, lookup, publishedRegistry],
  );

  const clearRegistry = useCallback(
    () => setForm((f) => ({ ...f, registry: null })),
    [],
  );

  const submit = useCallback(
    async (addAnother: boolean) => {
      const { record, errors } = fromForm(form);
      setInvalid(errors);
      if (!record || errors.length > 0) {
        setError("record_invalid");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await onSave(record, addAnother);
        if (addAnother) {
          setForm((f) => ({
            ...toForm(
              { schema_version: RECORD_SCHEMA_VERSION },
              f.charity_country,
            ),
            vendor_platform: f.vendor_platform,
            charity_name: f.charity_name,
            charity_country: f.charity_country,
            charity_tax_id: f.charity_tax_id,
            registry: f.registry,
          }));
          setChecked(new Set());
        }
      } catch (err) {
        setError(toPrivateGivingError(err, "storage_failed").code);
      } finally {
        setBusy(false);
      }
    },
    [form, onSave],
  );
  const onSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      void submit(false);
    },
    [submit],
  );
  const onSaveAnother = useCallback(() => void submit(true), [submit]);

  const fieldError = (name: string) => {
    if (!invalid.includes(name)) return null;
    const key =
      name === "charity_tax_id" && isUs
        ? "privateGiving.form.invalid.charity_tax_id_us"
        : `privateGiving.form.invalid.${name}`;
    return (
      <p className="mt-1 text-xs text-red-700 dark:text-red-400">{t(key)}</p>
    );
  };

  const title = existing
    ? t("privateGiving.form.editTitle")
    : fromReceipt
      ? t("privateGiving.form.receiptTitle")
      : t("privateGiving.form.addTitle");

  const lookupLabel = lookupBusy
    ? t("privateGiving.irs.looking")
    : isUs
      ? t("privateGiving.irs.lookup")
      : publishedRegistry
        ? t("privateGiving.registry.lookupNamed", {
            registry: publishedRegistry.registryName,
          })
        : t("privateGiving.irs.lookup");

  return (
    <Section id="pg-form" title={title}>
      {findings?.isGiveProtocolReceipt && (
        <p className="flex gap-2 rounded-lg bg-blue-50 dark:bg-blue-900/20 p-3 text-sm text-blue-900 dark:text-blue-100 mb-4">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          {t("privateGiving.form.giveProtocolReceipt")}
        </p>
      )}
      {fromReceipt && findings && !findings.readable && (
        <p className="flex gap-2 rounded-lg bg-gray-100 dark:bg-gray-900 p-3 text-sm text-gray-800 dark:text-gray-200 mb-4">
          <Info className="h-4 w-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          {receiptKind === "image"
            ? t("privateGiving.form.imageNotRead")
            : t("privateGiving.form.notReadable")}
        </p>
      )}
      {fromReceipt && findings?.readable && (
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          {prefilled && prefilled.size > 0
            ? t("privateGiving.form.checkHighlighted")
            : t("privateGiving.form.nothingFound")}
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

      <form onSubmit={onSubmit} noValidate>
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
              placeholder={
                isUs
                  ? t("privateGiving.form.taxIdPlaceholderUs")
                  : t("privateGiving.form.taxIdPlaceholder")
              }
              maxLength={40}
            />
            {fieldError("charity_tax_id")}
          </div>
          <div className="flex items-end">
            {publishedRegistry ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Search className="h-4 w-4" />}
                onClick={runLookup}
                disabled={lookupBusy || !canLookup}
              >
                {lookupLabel}
              </Button>
            ) : form.charity_country ? (
              <p className="text-xs text-gray-600 dark:text-gray-400 pb-2">
                {t("privateGiving.registry.unavailable", {
                  country: selectedCountryLabel,
                })}
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-2 -mt-2">
            {!form.charity_country ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {t("privateGiving.registry.selectCountryPrompt")}
              </p>
            ) : (
              publishedRegistry && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {t("privateGiving.irs.privacy")}
                </p>
              )
            )}
            {lookup?.is_dev_sample && (
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                {t("privateGiving.registry.devSampleNote")}
              </p>
            )}
            {lookup && !lookup.registry_available && (
              <p
                className="mt-2 text-sm text-gray-700 dark:text-gray-300"
                aria-live="polite"
              >
                {t("privateGiving.registry.unavailable", {
                  country: selectedCountryLabel,
                })}
              </p>
            )}
            {lookup &&
              lookup.registry_available &&
              !lookup.found &&
              !form.registry && (
                <p
                  className="mt-2 text-sm text-gray-700 dark:text-gray-300"
                  aria-live="polite"
                >
                  {t("privateGiving.registry.notFound", {
                    registry:
                      lookup.registry_name ??
                      publishedRegistry?.registryName ??
                      "",
                  })}
                </p>
              )}
            {lookup &&
              lookup.registry_available &&
              lookup.found &&
              !hasLookupTaxId && (
                <ul className="mt-2 space-y-1" aria-live="polite">
                  {lookup.matches.map((match, index) => (
                    <li
                      key={match.tax_id}
                      className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200"
                    >
                      <span>
                        {match.name} ·{" "}
                        {formatTaxId(match.tax_id, form.charity_country)}
                        {match.city ? ` · ${match.city}` : ""}
                        {match.state ? `, ${match.state}` : ""}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-index={index}
                        onClick={chooseMatch}
                      >
                        {t("privateGiving.irs.use")}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            {form.registry && (
              <p className="mt-2 text-sm text-gray-800 dark:text-gray-200">
                {form.registry.on_list
                  ? form.registry.list_date
                    ? t("privateGiving.registry.onList", {
                        registry: form.registry.registry_name,
                        date: formatIsoDate(form.registry.list_date, language),
                      })
                    : t("privateGiving.registry.onListUndated", {
                        registry: form.registry.registry_name,
                      })
                  : t("privateGiving.registry.notFound", {
                      registry: form.registry.registry_name,
                    })}
                {form.registry.listed_name
                  ? ` (${form.registry.listed_name})`
                  : ""}{" "}
                <button
                  type="button"
                  className="text-blue-600 dark:text-blue-400 underline text-xs"
                  onClick={clearRegistry}
                >
                  {t("privateGiving.irs.clear")}
                </button>
              </p>
            )}
          </div>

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
            {fieldError("amount_minor")}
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
              {[...new Set([...CURRENCIES, form.currency].filter(Boolean))].map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ),
              )}
            </select>
            {fieldError("currency")}
          </div>
          {findings && findings.amounts.length > 1 && (
            <div className="sm:col-span-2 -mt-2">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                {t("privateGiving.form.amountsFound")}
              </p>
              <div className="flex flex-wrap gap-2">
                {findings.amounts.slice(0, 8).map((a) => (
                  <button
                    key={`${a.minor}-${a.line}`}
                    type="button"
                    data-minor={a.minor}
                    data-currency={a.currency}
                    onClick={pickAmount}
                    title={a.line}
                    className="rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-xs text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    {formatMoney(a.minor, a.currency, language)}
                  </button>
                ))}
              </div>
            </div>
          )}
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
            {fieldError("deductible_amount_minor")}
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
            {fieldError("donated_at")}
          </div>
          {findings && findings.dates.length > 1 && (
            <div className="sm:col-span-2 -mt-2">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                {t("privateGiving.form.datesFound")}
              </p>
              <div className="flex flex-wrap gap-2">
                {[...new Set(findings.dates.map((d) => d.iso))]
                  .slice(0, 8)
                  .map((iso) => (
                    <button
                      key={iso}
                      type="button"
                      data-iso={iso}
                      onClick={pickDate}
                      className="rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-xs text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                    >
                      {formatIsoDate(iso, language)}
                    </button>
                  ))}
              </div>
            </div>
          )}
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
              <option value="yes">
                {t("privateGiving.form.recurringYes")}
              </option>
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
            {busy
              ? t("privateGiving.form.saving")
              : t("privateGiving.form.save")}
          </Button>
          {fromReceipt && !existing && (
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
            {fromReceipt && !existing
              ? t("privateGiving.form.doneWithReceipt")
              : t("common.cancel")}
          </Button>
        </div>
        <ErrorMessage code={error} />
      </form>
    </Section>
  );
};

export default GiftRecordForm;
