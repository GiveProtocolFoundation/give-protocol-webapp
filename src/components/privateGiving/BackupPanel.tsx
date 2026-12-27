/**
 * Backup, copies and restore of private giving records.
 * @module components/privateGiving/BackupPanel
 */

import React, { useCallback, useRef, useState } from "react";
import { Download, FileSpreadsheet, Printer, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { recordsSinceBackup } from "@/lib/privateGiving/analysis";
import {
  buildBackupJson,
  buildCsv,
  datedFileName,
  downloadTextFile,
  parseBackupJson,
  type ParsedBackup,
} from "@/lib/privateGiving/backup";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import type { RestoreResult } from "@/lib/privateGiving/privateGivingService";
import { openPrintableCopy, sortForPrint } from "@/lib/privateGiving/printCopy";
import {
  formatTaxId,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";
import { ErrorMessage, Section } from "./shared";
import { formatIsoDate, formatMoney } from "./format";

interface Props {
  records: StoredGiftRecord[];
  lastBackupAt: string | null;
  onBackedUp: () => Promise<void>;
  onRestore: (records: StoredGiftRecord[]) => Promise<RestoreResult>;
}

const FILE_BASE = "give-protocol-private-giving";

/** Backup and restore section */
export const BackupPanel: React.FC<Props> = ({
  records,
  lastBackupAt,
  onBackedUp,
  onRestore,
}) => {
  const { t, language } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [pending, setPending] = useState<ParsedBackup | null>(null);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const changed = recordsSinceBackup(records, lastBackupAt);

  const startBackup = useCallback(() => {
    setConfirming(true);
    setUnderstood(false);
  }, []);
  const cancelBackup = useCallback(() => setConfirming(false), []);
  const toggleUnderstood = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setUnderstood(e.target.checked),
    [],
  );
  const downloadBackup = useCallback(async () => {
    setError(null);
    downloadTextFile(
      buildBackupJson(records),
      datedFileName(FILE_BASE, "json"),
      "application/json",
    );
    setConfirming(false);
    try {
      await onBackedUp();
    } catch (err) {
      setError(toPrivateGivingError(err, "storage_failed").code);
    }
  }, [records, onBackedUp]);

  const downloadCsv = useCallback(() => {
    downloadTextFile(
      buildCsv(records),
      datedFileName(FILE_BASE, "csv"),
      "text/csv;charset=utf-8",
    );
  }, [records]);

  const print = useCallback(() => {
    const opened = openPrintableCopy({
      lang: language,
      dir: language === "ar" ? "rtl" : "ltr",
      title: t("privateGiving.print.title"),
      subtitle: t("privateGiving.print.subtitle", {
        date: formatIsoDate(new Date().toISOString(), language),
        count: records.length,
      }),
      notice: t("privateGiving.notice.standing"),
      headers: [
        t("privateGiving.form.date"),
        t("privateGiving.form.charityName"),
        t("privateGiving.form.country"),
        t("privateGiving.form.taxId"),
        t("privateGiving.form.amount"),
        t("privateGiving.form.deductible"),
        t("privateGiving.form.platform"),
        t("privateGiving.form.reference"),
        t("privateGiving.form.notes"),
      ],
      rows: sortForPrint(records).map(({ data }) => [
        formatIsoDate(data.donated_at, language),
        data.charity_name ?? "",
        data.charity_country ?? "",
        formatTaxId(data.charity_tax_id, data.charity_country),
        formatMoney(data.amount_minor, data.currency, language),
        formatMoney(data.deductible_amount_minor, data.currency, language),
        data.vendor_platform ?? "",
        data.external_receipt_ref ?? "",
        data.notes ?? "",
      ]),
    });
    setPopupBlocked(!opened);
  }, [records, language, t]);

  const pickRestore = useCallback(() => fileInput.current?.click(), []);
  const onRestoreFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      setResult(null);
      setError(null);
      if (!file) return;
      try {
        setPending(parseBackupJson(await file.text()));
      } catch (err) {
        setError(toPrivateGivingError(err, "backup_invalid").code);
      }
    },
    [],
  );
  const cancelRestore = useCallback(() => setPending(null), []);
  const confirmRestore = useCallback(async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await onRestore(pending.records));
      setPending(null);
    } catch (err) {
      setError(toPrivateGivingError(err, "storage_failed").code);
    } finally {
      setBusy(false);
    }
  }, [pending, onRestore]);

  return (
    <Section id="pg-backup" title={t("privateGiving.backup.title")}>
      <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">
        {lastBackupAt
          ? t("privateGiving.backup.lastBackup", {
              date: formatIsoDate(lastBackupAt, language),
              count: changed,
            })
          : t("privateGiving.backup.never")}
      </p>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
        {t("privateGiving.backup.why")}
      </p>

      {confirming ? (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4 mb-4">
          <p className="text-sm text-amber-900 dark:text-amber-100 mb-3">
            {t("privateGiving.backup.unencryptedWarning")}
          </p>
          <label className="flex items-start gap-2 text-sm text-gray-900 dark:text-white mb-3">
            <input
              type="checkbox"
              className="mt-1"
              checked={understood}
              onChange={toggleUnderstood}
            />
            <span>{t("privateGiving.backup.understand")}</span>
          </label>
          <div className="flex gap-2">
            <Button
              onClick={downloadBackup}
              disabled={!understood}
              icon={<Download className="h-4 w-4" />}
            >
              {t("privateGiving.backup.download")}
            </Button>
            <Button variant="ghost" onClick={cancelBackup}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 mb-4">
          <Button
            onClick={startBackup}
            disabled={records.length === 0}
            icon={<Download className="h-4 w-4" />}
          >
            {t("privateGiving.backup.download")}
          </Button>
          <Button
            variant="secondary"
            onClick={downloadCsv}
            disabled={records.length === 0}
            icon={<FileSpreadsheet className="h-4 w-4" />}
          >
            {t("privateGiving.backup.csv")}
          </Button>
          <Button
            variant="secondary"
            onClick={print}
            disabled={records.length === 0}
            icon={<Printer className="h-4 w-4" />}
          >
            {t("privateGiving.backup.print")}
          </Button>
        </div>
      )}
      {popupBlocked && (
        <p className="text-sm text-amber-800 dark:text-amber-300 mb-4">
          {t("privateGiving.backup.popupBlocked")}
        </p>
      )}

      <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
        {t("privateGiving.restore.title")}
      </h3>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
        {t("privateGiving.restore.explain")}
      </p>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        onChange={onRestoreFile}
        aria-label={t("privateGiving.restore.pick")}
        tabIndex={-1}
      />
      {pending ? (
        <div className="rounded-lg bg-gray-50 dark:bg-gray-900 p-4">
          <p className="text-sm text-gray-800 dark:text-gray-200 mb-1">
            {t("privateGiving.restore.summary", {
              count: pending.records.length,
            })}
          </p>
          {pending.invalid > 0 && (
            <p className="text-sm text-amber-800 dark:text-amber-300 mb-1">
              {t("privateGiving.restore.invalid", { count: pending.invalid })}
            </p>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            {t("privateGiving.restore.noDuplicates")}
          </p>
          <div className="flex gap-2">
            <Button
              onClick={confirmRestore}
              disabled={busy || pending.records.length === 0}
            >
              {busy
                ? t("privateGiving.restore.restoring")
                : t("privateGiving.restore.confirm")}
            </Button>
            <Button variant="ghost" onClick={cancelRestore} disabled={busy}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="secondary"
          onClick={pickRestore}
          icon={<Upload className="h-4 w-4" />}
        >
          {t("privateGiving.restore.pick")}
        </Button>
      )}
      {result && (
        <p
          className="mt-3 text-sm text-green-800 dark:text-green-300"
          role="status"
        >
          {t("privateGiving.restore.done", {
            added: result.added,
            present: result.alreadyPresent,
          })}
        </p>
      )}
      <ErrorMessage code={error} />
    </Section>
  );
};

export default BackupPanel;
