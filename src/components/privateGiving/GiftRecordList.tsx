/**
 * Records list with year filter, search, totals and possible duplicates.
 * @module components/privateGiving/GiftRecordList
 */

import React, { useCallback, useMemo, useState } from "react";
import { AlertTriangle, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import {
  filterRecords,
  findPossibleDuplicates,
  giftYears,
  totalsByCurrency,
} from "@/lib/privateGiving/analysis";
import {
  formatTaxId,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import { Section } from "./shared";
import { formatIsoDate, formatMoney, inputClass } from "./format";

type TranslateFn = (
  key: string,
  options?: Record<string, unknown>,
) => string;

interface Props {
  records: StoredGiftRecord[];
  onEdit: (record: StoredGiftRecord) => void;
  onDelete: (id: string) => Promise<void>;
}

/**
 * Format the registry status badge label for a gift record
 * @param registry - Saved registry lookup snapshot
 * @param language - Active UI language
 * @param translate - i18n translator function
 * @returns Localized factual badge label
 */
function formatRegistryBadge(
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

interface GiftRecordBadgesProps {
  gift: GiftRecordV1;
  isDuplicate: boolean;
  language: string;
  t: TranslateFn;
}

/** Status pills rendered beneath a gift record summary */
const GiftRecordBadges: React.FC<GiftRecordBadgesProps> = ({
  gift,
  isDuplicate,
  language,
  t,
}) => (
  <div className="mt-1 flex flex-wrap gap-2">
    {gift.is_recurring && (
      <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-700 dark:text-gray-300">
        {t("privateGiving.list.recurring")}
      </span>
    )}
    {gift.registry_lookup_result && (
      <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-700 dark:text-gray-300">
        {formatRegistryBadge(gift.registry_lookup_result, language, t)}
      </span>
    )}
    {isDuplicate && (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-xs text-amber-900 dark:text-amber-200">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        {t("privateGiving.list.possibleDuplicate")}
      </span>
    )}
  </div>
);

interface GiftRecordRowProps {
  record: StoredGiftRecord;
  isDuplicate: boolean;
  isConfirming: boolean;
  isBusy: boolean;
  language: string;
  onEditClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onAskDelete: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  t: TranslateFn;
}

/** Single row in the private giving records list */
const GiftRecordRow: React.FC<GiftRecordRowProps> = ({
  record,
  isDuplicate,
  isConfirming,
  isBusy,
  language,
  onEditClick,
  onAskDelete,
  onConfirmDelete,
  onCancelDelete,
  t,
}) => {
  const gift = record.data;
  return (
    <li className="py-3 flex flex-wrap gap-3 items-start justify-between">
      <div className="min-w-0">
        <p className="font-medium text-gray-900 dark:text-white break-words">
          {gift.charity_name || t("privateGiving.list.noCharity")}
        </p>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {formatIsoDate(gift.donated_at, language) ||
            t("privateGiving.list.noDate")}
          {gift.charity_country ? ` · ${gift.charity_country}` : ""}
          {gift.charity_tax_id
            ? ` · ${formatTaxId(gift.charity_tax_id, gift.charity_country)}`
            : ""}
          {gift.vendor_platform ? ` · ${gift.vendor_platform}` : ""}
        </p>
        <GiftRecordBadges
          gift={gift}
          isDuplicate={isDuplicate}
          language={language}
          t={t}
        />
      </div>
      <div className="text-end">
        <p className="font-medium text-gray-900 dark:text-white">
          {formatMoney(gift.amount_minor, gift.currency, language) ||
            t("privateGiving.list.noAmount")}
        </p>
        {gift.deductible_amount_minor != null && (
          <p className="text-xs text-gray-600 dark:text-gray-400">
            {t("privateGiving.list.deductibleShort", {
              amount: formatMoney(
                gift.deductible_amount_minor,
                gift.currency,
                language,
              ),
            })}
          </p>
        )}
        {isConfirming ? (
          <div className="mt-2 flex gap-2 justify-end">
            <Button
              size="sm"
              variant="danger"
              onClick={onConfirmDelete}
              disabled={isBusy}
            >
              {t("privateGiving.list.confirmDelete")}
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancelDelete}>
              {t("common.cancel")}
            </Button>
          </div>
        ) : (
          <div className="mt-2 flex gap-1 justify-end">
            <Button
              size="sm"
              variant="ghost"
              data-id={record.id}
              onClick={onEditClick}
              icon={<Pencil className="h-4 w-4" />}
              aria-label={t("privateGiving.list.editAria")}
            >
              {t("common.edit")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              data-id={record.id}
              onClick={onAskDelete}
              icon={<Trash2 className="h-4 w-4" />}
              aria-label={t("privateGiving.list.deleteAria")}
            >
              {t("common.delete")}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
};

/** The donor's records */
export const GiftRecordList: React.FC<Props> = ({
  records,
  onEdit,
  onDelete,
}) => {
  const { t, language } = useTranslation();
  const [year, setYear] = useState("");
  const [query, setQuery] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const years = useMemo(() => giftYears(records), [records]);
  const visible = useMemo(
    () => filterRecords(records, year, query),
    [records, year, query],
  );
  const duplicates = useMemo(() => findPossibleDuplicates(records), [records]);
  const { totals, missingAmount } = useMemo(
    () => totalsByCurrency(visible),
    [visible],
  );

  const onYear = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) =>
      setYear(event.target.value),
    [],
  );
  const onQuery = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) =>
      setQuery(event.target.value),
    [],
  );
  const edit = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const recordItem = records.find(
        (entry) => entry.id === event.currentTarget.dataset.id,
      );
      if (recordItem) onEdit(recordItem);
    },
    [records, onEdit],
  );
  const askDelete = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) =>
      setConfirmId(event.currentTarget.dataset.id ?? null),
    [],
  );
  const cancelDelete = useCallback(() => setConfirmId(null), []);
  const confirmDelete = useCallback(async () => {
    if (!confirmId) return;
    setBusyId(confirmId);
    try {
      await onDelete(confirmId);
    } finally {
      setBusyId(null);
      setConfirmId(null);
    }
  }, [confirmId, onDelete]);

  return (
    <Section id="pg-records" title={t("privateGiving.list.title")}>
      <div className="flex flex-wrap gap-3 mb-4">
        <label htmlFor="pg-year" className="sr-only">
          {t("privateGiving.list.year")}
        </label>
        <select
          id="pg-year"
          className={`${inputClass} w-auto`}
          value={year}
          onChange={onYear}
        >
          <option value="">{t("privateGiving.list.allYears")}</option>
          {years.map((yearOption) => (
            <option key={yearOption} value={yearOption}>
              {yearOption}
            </option>
          ))}
          <option value="undated">{t("privateGiving.list.undated")}</option>
        </select>
        <label htmlFor="pg-search" className="sr-only">
          {t("privateGiving.list.search")}
        </label>
        <input
          id="pg-search"
          type="search"
          className={`${inputClass} flex-1 min-w-[12rem]`}
          value={query}
          onChange={onQuery}
          placeholder={t("privateGiving.list.searchPlaceholder")}
        />
      </div>

      <div
        className="rounded-lg bg-gray-50 dark:bg-gray-900 p-3 mb-4 text-sm text-gray-800 dark:text-gray-200"
        aria-live="polite"
      >
        <p className="font-medium mb-1">
          {t("privateGiving.list.totalsHeading", { count: visible.length })}
        </p>
        {totals.length === 0 && <p>{t("privateGiving.list.noTotals")}</p>}
        {totals.map((total) => (
          <p key={total.currency}>
            {t("privateGiving.list.totalLine", {
              amount: formatMoney(total.amountMinor, total.currency, language),
              deductible: formatMoney(
                total.deductibleMinor,
                total.currency,
                language,
              ),
              count: total.count,
            })}
          </p>
        ))}
        {missingAmount > 0 && (
          <p className="text-gray-600 dark:text-gray-400">
            {t("privateGiving.list.missingAmount", { count: missingAmount })}
          </p>
        )}
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {t("privateGiving.list.totalsNote")}
        </p>
      </div>

      {records.length === 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t("privateGiving.list.empty")}
        </p>
      )}
      {records.length > 0 && visible.length === 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t("privateGiving.list.noMatches")}
        </p>
      )}
      {visible.length > 0 && (
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {visible.map((recordItem) => (
            <GiftRecordRow
              key={recordItem.id}
              record={recordItem}
              isDuplicate={duplicates.has(recordItem.id)}
              isConfirming={confirmId === recordItem.id}
              isBusy={busyId === recordItem.id}
              language={language}
              onEditClick={edit}
              onAskDelete={askDelete}
              onConfirmDelete={confirmDelete}
              onCancelDelete={cancelDelete}
              t={t}
            />
          ))}
        </ul>
      )}
    </Section>
  );
};

export default GiftRecordList;
