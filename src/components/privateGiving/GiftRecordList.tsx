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
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import { Section } from "./shared";
import { formatIsoDate, formatMoney, inputClass } from "./format";

interface Props {
  records: StoredGiftRecord[];
  onEdit: (record: StoredGiftRecord) => void;
  onDelete: (id: string) => Promise<void>;
}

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
    (e: React.ChangeEvent<HTMLSelectElement>) => setYear(e.target.value),
    [],
  );
  const onQuery = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value),
    [],
  );
  const edit = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const record = records.find((r) => r.id === e.currentTarget.dataset.id);
      if (record) onEdit(record);
    },
    [records, onEdit],
  );
  const askDelete = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) =>
      setConfirmId(e.currentTarget.dataset.id ?? null),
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
        <div>
          <label htmlFor="pg-year" className="sr-only">
            {t("privateGiving.list.year")}
          </label>
          <select
            id="pg-year"
            className={inputClass}
            value={year}
            onChange={onYear}
          >
            <option value="">{t("privateGiving.list.allYears")}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
            <option value="undated">{t("privateGiving.list.undated")}</option>
          </select>
        </div>
        <div className="flex-1 min-w-[12rem]">
          <label htmlFor="pg-search" className="sr-only">
            {t("privateGiving.list.search")}
          </label>
          <input
            id="pg-search"
            type="search"
            className={inputClass}
            value={query}
            onChange={onQuery}
            placeholder={t("privateGiving.list.searchPlaceholder")}
          />
        </div>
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

      {records.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t("privateGiving.list.empty")}
        </p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t("privateGiving.list.noMatches")}
        </p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {visible.map((record) => {
            const d = record.data;
            return (
              <li
                key={record.id}
                className="py-3 flex flex-wrap gap-3 items-start justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white break-words">
                    {d.charity_name || t("privateGiving.list.noCharity")}
                  </p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    {formatIsoDate(d.donated_at, language) ||
                      t("privateGiving.list.noDate")}
                    {d.charity_country ? ` · ${d.charity_country}` : ""}
                    {d.charity_tax_id
                      ? ` · ${formatTaxId(d.charity_tax_id, d.charity_country)}`
                      : ""}
                    {d.vendor_platform ? ` · ${d.vendor_platform}` : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {d.is_recurring && (
                      <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-700 dark:text-gray-300">
                        {t("privateGiving.list.recurring")}
                      </span>
                    )}
                    {d.registry_lookup_result && (
                      <span className="rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs text-gray-700 dark:text-gray-300">
                        {d.registry_lookup_result.on_list
                          ? d.registry_lookup_result.list_date
                            ? t("privateGiving.registry.onList", {
                                registry:
                                  d.registry_lookup_result.registry_name,
                                date: formatIsoDate(
                                  d.registry_lookup_result.list_date,
                                  language,
                                ),
                              })
                            : t("privateGiving.registry.onListUndated", {
                                registry:
                                  d.registry_lookup_result.registry_name,
                              })
                          : t("privateGiving.registry.notFound", {
                              registry: d.registry_lookup_result.registry_name,
                            })}
                      </span>
                    )}
                    {duplicates.has(record.id) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-xs text-amber-900 dark:text-amber-200">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        {t("privateGiving.list.possibleDuplicate")}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-end">
                  <p className="font-medium text-gray-900 dark:text-white">
                    {formatMoney(d.amount_minor, d.currency, language) ||
                      t("privateGiving.list.noAmount")}
                  </p>
                  {d.deductible_amount_minor != null && (
                    <p className="text-xs text-gray-600 dark:text-gray-400">
                      {t("privateGiving.list.deductibleShort", {
                        amount: formatMoney(
                          d.deductible_amount_minor,
                          d.currency,
                          language,
                        ),
                      })}
                    </p>
                  )}
                  {confirmId === record.id ? (
                    <div className="mt-2 flex gap-2 justify-end">
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={confirmDelete}
                        disabled={busyId === record.id}
                      >
                        {t("privateGiving.list.confirmDelete")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={cancelDelete}>
                        {t("common.cancel")}
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-2 flex gap-1 justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        data-id={record.id}
                        onClick={edit}
                        icon={<Pencil className="h-4 w-4" />}
                        aria-label={t("privateGiving.list.editAria")}
                      >
                        {t("common.edit")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        data-id={record.id}
                        onClick={askDelete}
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
          })}
        </ul>
      )}
    </Section>
  );
};

export default GiftRecordList;
