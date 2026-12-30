/**
 * Form to add or edit a private giving record. Every field is optional and
 * editable; fields filled in from a receipt are highlighted for checking.
 * Supports multi-country organizations with country-specific published charity
 * registry lookups (IRS for US, CRA for Canada, Charity Commission for GB, SAT
 * for Mexico).
 * @module components/privateGiving/GiftRecordForm
 */

import React, { useCallback, useMemo, useState } from "react";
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
  RECORD_SCHEMA_VERSION,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import type {
  PrefilledField,
  ReceiptFindings,
} from "@/lib/privateGiving/receipt/receiptExtract";
import {
  fromForm,
  getLookupReadiness,
  mergeBlankFormSuggestions,
  resolveFormTitle,
  resolveLookupLabel,
  toForm,
  type FormState,
} from "./giftRecordFormHelpers";
import {
  GiftRecordFieldsGrid,
  GiftRecordFormFooter,
  ReceiptFindingsBanners,
} from "./GiftRecordFormParts";
import { JevReceiptHelper } from "./JevReceiptHelper";
import { Section } from "./shared";

const LAST_COUNTRY_STORAGE_KEY = "gp-private-giving-last-country";

/**
 * Returns a country's name in the app language, falling back to the English name.
 * @param code - Two-letter ISO country code
 * @param fallback - English country name fallback
 * @param language - Active UI language
 * @returns Localized country label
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

/**
 * Read the donor's last chosen country for new manual entries
 * @returns Two-letter ISO code or empty string
 */
function readLastCountry(): string {
  try {
    const saved = localStorage.getItem(LAST_COUNTRY_STORAGE_KEY);
    return saved && /^[A-Z]{2}$/.test(saved) ? saved : "";
  } catch {
    return "";
  }
}

/**
 * Persist the donor's last chosen country for new manual entries
 * @param country - Two-letter ISO country code
 */
function saveLastCountry(country: string): void {
  try {
    if (country && /^[A-Z]{2}$/.test(country)) {
      localStorage.setItem(LAST_COUNTRY_STORAGE_KEY, country);
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Build a blank form preserving charity and platform fields for another entry
 * @param prevForm - Previous form state
 * @returns Reset form state ready for the next gift on the same receipt
 */
function buildNextReceiptForm(prevForm: FormState): FormState {
  return {
    ...toForm(
      { schema_version: RECORD_SCHEMA_VERSION },
      prevForm.charity_country,
    ),
    vendor_platform: prevForm.vendor_platform,
    charity_name: prevForm.charity_name,
    charity_country: prevForm.charity_country,
    charity_tax_id: prevForm.charity_tax_id,
    registry: prevForm.registry,
  };
}

interface Props {
  initial: GiftRecordV1;
  prefilled?: Set<PrefilledField>;
  findings?: ReceiptFindings | null;
  receiptKind?: "pdf" | "email" | "text" | "image" | null;
  receiptText?: string | null;
  existing?: StoredGiftRecord;
  records: StoredGiftRecord[];
  onSave: (data: GiftRecordV1, addAnother: boolean) => Promise<void>;
  onCancel: () => void;
}

/** Add or edit a private giving record */
export const GiftRecordForm: React.FC<Props> = ({
  initial,
  prefilled,
  findings,
  receiptKind,
  receiptText,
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
  const [jevPrefilled, setJevPrefilled] = useState<Set<PrefilledField>>(
    () => new Set(),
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
        .sort((first, second) =>
          first.label.localeCompare(second.label, language),
        ),
    [countries, language],
  );

  const selectedCountryLabel = useMemo(() => {
    if (!form.charity_country) return "";
    return (
      countryOptions.find((option) => option.code === form.charity_country)
        ?.label ?? form.charity_country
    );
  }, [countryOptions, form.charity_country]);

  const publishedRegistry = useMemo(
    () => getPublishedRegistry(form.charity_country),
    [form.charity_country],
  );

  const { normalizedTaxId, isUs, hasLookupTaxId, canLookup } = useMemo(
    () =>
      getLookupReadiness(
        form.charity_country,
        form.charity_tax_id,
        form.charity_name,
        Boolean(publishedRegistry),
      ),
    [
      form.charity_country,
      form.charity_tax_id,
      form.charity_name,
      publishedRegistry,
    ],
  );

  const update = useCallback((field: keyof FormState, value: string) => {
    setForm((prevForm) => ({ ...prevForm, [field]: value }));
    setChecked((prevChecked) => new Set(prevChecked).add(field));
  }, []);

  const onField = useCallback(
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) => {
      const name = event.target.name as keyof FormState;
      const value = event.target.value;
      if (name === "charity_country") {
        setLookup(null);
        setError(null);
        setForm((prevForm) => ({
          ...prevForm,
          charity_country: value,
          registry: null,
        }));
        setChecked((prevChecked) => new Set(prevChecked).add(name));
        saveLastCountry(value);
        return;
      }
      update(name, value);
    },
    [update],
  );

  const combinedPrefilled = useMemo(() => {
    const merged = new Set<PrefilledField>(prefilled);
    for (const field of jevPrefilled) merged.add(field);
    return merged;
  }, [jevPrefilled, prefilled]);

  const highlight = useCallback(
    (field: PrefilledField, formField: keyof FormState) =>
      combinedPrefilled.has(field) && !checked.has(formField)
        ? "ring-2 ring-amber-400 dark:ring-amber-500"
        : "",
    [combinedPrefilled, checked],
  );

  const latestForm = React.useRef(form);
  React.useLayoutEffect(() => {
    latestForm.current = form;
  }, [form]);

  const applyJevSuggestions = useCallback(
    (suggested: GiftRecordV1, fields: Set<PrefilledField>): number => {
      const { nextForm, appliedFields } = mergeBlankFormSuggestions(
        latestForm.current,
        suggested,
        fields,
      );
      if (appliedFields.length > 0) {
        latestForm.current = nextForm;
        setForm(nextForm);
        setJevPrefilled((prev) => {
          const next = new Set(prev);
          for (const field of appliedFields) next.add(field);
          return next;
        });
      }
      return appliedFields.length;
    },
    [],
  );

  const current = useMemo(() => fromForm(form).record, [form]);
  const possibleDuplicate = useMemo(
    () => (current ? matchesExisting(current, records, existing?.id) : false),
    [current, records, existing],
  );

  const pickAmount = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const { minor, currency } = event.currentTarget.dataset;
      update("amount", formatMinorForInput(Number(minor)));
      if (currency) update("currency", currency);
    },
    [update],
  );
  const pickDate = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      update("donated_at", event.currentTarget.dataset.iso ?? "");
    },
    [update],
  );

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
        setForm((prevForm) => ({
          ...prevForm,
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
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const match = lookup?.matches[
        Number(event.currentTarget.dataset.index)
      ] as RegistryMatch | undefined;
      if (!match || !lookup) return;
      const registryName =
        lookup.registry_name ??
        publishedRegistry?.registryName ??
        form.charity_country;
      setForm((prevForm) => ({
        ...prevForm,
        charity_name: prevForm.charity_name || match.name,
        charity_tax_id: formatTaxId(match.tax_id, prevForm.charity_country),
        registry: {
          registry_name: registryName,
          country: prevForm.charity_country,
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

  const clearRegistry = useCallback(() => {
    setForm((prevForm) => ({ ...prevForm, registry: null }));
  }, []);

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
          setForm(buildNextReceiptForm);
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
    (event: React.FormEvent) => {
      event.preventDefault();
      submit(false).catch(() => {
        // Errors are handled inside submit
      });
    },
    [submit],
  );
  const onSaveAnother = useCallback(() => {
    submit(true).catch(() => {
      // Errors are handled inside submit
    });
  }, [submit]);

  const title = resolveFormTitle(t, Boolean(existing), fromReceipt);
  const lookupLabel = resolveLookupLabel(
    t,
    lookupBusy,
    isUs,
    publishedRegistry?.registryName ?? null,
  );

  return (
    <Section id="pg-form" title={title}>
      <ReceiptFindingsBanners
        findings={findings}
        fromReceipt={fromReceipt}
        receiptKind={receiptKind}
        prefilled={combinedPrefilled}
        t={t}
      />
      {fromReceipt && !existing && (
        <JevReceiptHelper
          receiptText={receiptText}
          readable={Boolean(findings?.readable)}
          onApplySuggestions={applyJevSuggestions}
        />
      )}
      <form onSubmit={onSubmit} noValidate>
        <GiftRecordFieldsGrid
          form={form}
          countryOptions={countryOptions}
          selectedCountryLabel={selectedCountryLabel}
          publishedRegistry={publishedRegistry}
          findings={findings}
          invalid={invalid}
          isUs={isUs}
          hasLookupTaxId={hasLookupTaxId}
          canLookup={canLookup}
          lookup={lookup}
          lookupBusy={lookupBusy}
          lookupLabel={lookupLabel}
          language={language}
          highlight={highlight}
          onField={onField}
          onRunLookup={runLookup}
          onChooseMatch={chooseMatch}
          onClearRegistry={clearRegistry}
          onPickAmount={pickAmount}
          onPickDate={pickDate}
          t={t}
        />
        <GiftRecordFormFooter
          possibleDuplicate={possibleDuplicate}
          fromReceipt={fromReceipt}
          existing={existing}
          busy={busy}
          error={error}
          onSaveAnother={onSaveAnother}
          onCancel={onCancel}
          t={t}
        />
      </form>
    </Section>
  );
};

export default GiftRecordForm;
