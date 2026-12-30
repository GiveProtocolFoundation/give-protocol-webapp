/**
 * Private giving records: the donor's own record of gifts made outside
 * Give Protocol, encrypted in the browser.
 *
 * No analytics load on this page and Sentry gets no breadcrumbs from it. The
 * page is linked with a full page load, so a tag manager loaded elsewhere in
 * the session is not present here.
 * @module pages/donor/PrivateGivingPage
 */

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, FilePlus2, FileUp, Lock, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { BackupPanel } from "@/components/privateGiving/BackupPanel";
import { EmailInboxPanel } from "@/components/privateGiving/EmailInboxPanel";
import { GiftRecordForm } from "@/components/privateGiving/GiftRecordForm";
import { GiftRecordList } from "@/components/privateGiving/GiftRecordList";
import { PrivateGivingConsent } from "@/components/privateGiving/PrivateGivingConsent";
import { RecoveryCodeSetup } from "@/components/privateGiving/RecoveryCodeSetup";
import { UnlockVault } from "@/components/privateGiving/UnlockVault";
import {
  ErrorMessage,
  PrivateRecordsNotice,
  Section,
} from "@/components/privateGiving/shared";
import { usePageTitle } from "@/hooks/usePageTitle";
import { usePrivateGiving } from "@/hooks/usePrivateGiving";
import { useTranslation } from "@/hooks/useTranslation";
import { useRegisterDonationActive } from "@/lib/consent/DonationActiveContext";
import {
  backupPromptReason,
  recordsSinceBackup,
} from "@/lib/privateGiving/analysis";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  RECEIPT_ACCEPT,
  readReceiptFile,
  type ReadReceipt,
} from "@/lib/privateGiving/receipt/readReceiptFile";
import {
  deleteInboxItem,
  type ReceiptInboxRow,
} from "@/lib/privateGiving/emailInboxRepository";
import {
  suggestRecord,
  type PrefilledField,
  type ReceiptFindings,
} from "@/lib/privateGiving/receipt/receiptExtract";
import {
  emptyRecord,
  type GiftRecordV1,
  type StoredGiftRecord,
} from "@/lib/privateGiving/recordSchema";

const DISMISSED_BACKUP_BANNER_KEY = "gp-private-giving-dismissed-backup-banner";

/** Read which backup reminder cycle was dismissed */
function readDismissedBanner(): string | null {
  try {
    return localStorage.getItem(DISMISSED_BACKUP_BANNER_KEY);
  } catch {
    return null;
  }
}

/** What the form is showing */
type Editor =
  | { mode: "new"; initial: GiftRecordV1 }
  | { mode: "edit"; record: StoredGiftRecord }
  | {
      mode: "receipt";
      receiptId: number;
      initial: GiftRecordV1;
      prefilled: Set<PrefilledField>;
      findings: ReceiptFindings;
      kind: "pdf" | "email" | "text" | "image";
      text: string;
    };

/** The private giving records page */
const PrivateGivingPage: React.FC = () => {
  const { t } = useTranslation();
  usePageTitle(t("privateGiving.page.title"));
  // Same protection as payment screens: no analytics hits, replay paused
  useRegisterDonationActive();

  const pg = usePrivateGiving();
  const [consented, setConsented] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<PrivateGivingErrorCode | null>(
    null,
  );
  const [justReset, setJustReset] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deleteAllChecked, setDeleteAllChecked] = useState(false);
  const [actionError, setActionError] = useState<PrivateGivingErrorCode | null>(
    null,
  );
  const [dismissedBanner, setDismissedBanner] = useState<string | null>(
    readDismissedBanner,
  );
  const [activeInboxItem, setActiveInboxItem] =
    useState<ReceiptInboxRow | null>(null);
  const [inboxRefreshToken, setInboxRefreshToken] = useState(0);
  const receiptCounter = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const changed = recordsSinceBackup(
    pg.records,
    pg.vault?.last_backup_at ?? null,
  );
  const backupReason = useMemo(
    () =>
      backupPromptReason(
        pg.records.length,
        pg.vault?.last_backup_at ?? null,
        changed,
      ),
    [pg.records.length, pg.vault?.last_backup_at, changed],
  );
  const backupBannerKey = useMemo(() => {
    if (!backupReason) return null;
    if (backupReason === "first") return "first";
    if (backupReason === "yearly") return `yearly:${new Date().getFullYear()}`;
    return `changed:${pg.vault?.last_backup_at ?? "none"}`;
  }, [backupReason, pg.vault?.last_backup_at]);

  const dismissBackupBanner = useCallback(() => {
    if (!backupBannerKey) return;
    setDismissedBanner(backupBannerKey);
    try {
      localStorage.setItem(DISMISSED_BACKUP_BANNER_KEY, backupBannerKey);
    } catch {
      // Non-fatal: still hidden for this view
    }
  }, [backupBannerKey]);

  const accept = useCallback(() => setConsented(true), []);
  const reset = useCallback(
    async (code: string) => {
      await pg.resetVault(code);
      setJustReset(true);
    },
    [pg],
  );

  const addManual = useCallback(() => {
    setReadError(null);
    setEditor({ mode: "new", initial: emptyRecord() });
  }, []);
  const pickFile = useCallback(() => fileInput.current?.click(), []);
  const onFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    setReadError(null);
    try {
      const read = await readReceiptFile(file);
      const { record, prefilled } = suggestRecord(read.findings);
      receiptCounter.current += 1;
      setEditor({
        mode: "receipt",
        receiptId: receiptCounter.current,
        initial: record,
        prefilled,
        findings: read.findings,
        kind: read.kind,
        text: read.text,
      });
    } catch (err) {
      setReadError(toPrivateGivingError(err, "file_unreadable").code);
    } finally {
      setReading(false);
    }
  }, []);

  const onOpenInboxReceipt = useCallback(
    (read: ReadReceipt, inboxItem: ReceiptInboxRow) => {
      const suggestion = suggestRecord(read.findings);
      receiptCounter.current += 1;
      setActiveInboxItem(inboxItem);
      setEditor({
        mode: "receipt",
        receiptId: receiptCounter.current,
        initial: suggestion.record,
        prefilled: suggestion.prefilled,
        findings: read.findings,
        kind: read.kind,
        text: read.text,
      });
    },
    [],
  );

  const closeEditor = useCallback(() => {
    setEditor(null);
    setActiveInboxItem(null);
  }, []);
  const onDismissInboxReceipt = useCallback((inboxItemId: string) => {
    setActiveInboxItem((current) => {
      if (current?.id === inboxItemId) {
        setEditor(null);
        return null;
      }
      return current;
    });
  }, []);
  const onSave = useCallback(
    async (data: GiftRecordV1, addAnother: boolean) => {
      await pg.save(data, editor?.mode === "edit" ? editor.record : undefined);
      if (activeInboxItem) {
        const deleted = await deleteInboxItem(activeInboxItem)
          .then(() => true)
          .catch(() => false);
        if (deleted || !addAnother) {
          setActiveInboxItem(null);
        }
        setInboxRefreshToken((value) => value + 1);
      }
      if (!addAnother) setEditor(null);
    },
    [activeInboxItem, pg, editor],
  );
  const onEdit = useCallback(
    (record: StoredGiftRecord) => setEditor({ mode: "edit", record }),
    [],
  );

  const lock = useCallback(async () => {
    setEditor(null);
    await pg.lock();
  }, [pg]);
  const askDeleteAll = useCallback(() => setConfirmDeleteAll(true), []);
  const cancelDeleteAll = useCallback(() => {
    setConfirmDeleteAll(false);
    setDeleteAllChecked(false);
  }, []);
  const toggleDeleteAll = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setDeleteAllChecked(e.target.checked),
    [],
  );
  const deleteAll = useCallback(async () => {
    setActionError(null);
    try {
      await pg.deleteEverything();
      setConfirmDeleteAll(false);
      setDeleteAllChecked(false);
      setConsented(false);
      setEditor(null);
    } catch (err) {
      setActionError(toPrivateGivingError(err, "storage_failed").code);
    }
  }, [pg]);

  let body: React.ReactNode;
  if (pg.status === "loading") {
    body = (
      <div className="flex justify-center py-12">
        <LoadingSpinner size="lg" />
      </div>
    );
  } else if (pg.status === "error") {
    body = (
      <Section>
        <ErrorMessage code={pg.errorCode} />
        <Button className="mt-3" variant="secondary" onClick={pg.reload}>
          {t("privateGiving.page.retry")}
        </Button>
      </Section>
    );
  } else if (pg.status === "no-vault") {
    body = consented ? (
      <RecoveryCodeSetup
        title={t("privateGiving.recovery.title")}
        onConfirmed={pg.createVault}
      />
    ) : (
      <PrivateGivingConsent onAccept={accept} />
    );
  } else if (pg.status === "locked") {
    body = <UnlockVault onUnlock={pg.unlock} onReset={reset} />;
  } else {
    body = (
      <>
        {justReset && (
          <p
            className="rounded-lg bg-green-50 dark:bg-green-900/20 p-4 mb-6 text-sm text-green-900 dark:text-green-100"
            role="status"
          >
            {t("privateGiving.reset.done")}
          </p>
        )}
        {pg.unreadable > 0 && (
          <p className="rounded-lg bg-amber-50 dark:bg-amber-900/20 p-4 mb-6 text-sm text-amber-900 dark:text-amber-100">
            {t("privateGiving.page.unreadable", { count: pg.unreadable })}
          </p>
        )}
        {backupReason &&
          backupBannerKey &&
          dismissedBanner !== backupBannerKey && (
            <div
              className="flex gap-3 items-start rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-4 mb-6 text-sm text-amber-900 dark:text-amber-100"
              role="status"
            >
              <div className="flex-1 min-w-0">
                <p>
                  {t(`privateGiving.banner.${backupReason}`, {
                    count: changed,
                  })}
                </p>
                <a href="#pg-backup" className="underline font-medium">
                  {t("privateGiving.banner.action")}
                </a>
              </div>
              <button
                type="button"
                onClick={dismissBackupBanner}
                aria-label={t("privateGiving.banner.hide")}
                title={t("privateGiving.banner.hide")}
                className="self-start inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {t("privateGiving.banner.hide")}
                </span>
              </button>
            </div>
          )}

        {editor ? (
          <GiftRecordForm
            key={
              editor.mode === "edit"
                ? editor.record.id
                : editor.mode === "receipt"
                  ? `receipt-${editor.receiptId}`
                  : editor.mode
            }
            initial={
              editor.mode === "edit" ? editor.record.data : editor.initial
            }
            prefilled={editor.mode === "receipt" ? editor.prefilled : undefined}
            findings={editor.mode === "receipt" ? editor.findings : null}
            receiptKind={editor.mode === "receipt" ? editor.kind : null}
            receiptText={editor.mode === "receipt" ? editor.text : null}
            existing={editor.mode === "edit" ? editor.record : undefined}
            records={pg.records}
            onSave={onSave}
            onCancel={closeEditor}
          />
        ) : (
          <Section id="pg-add" title={t("privateGiving.add.title")}>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              {t("privateGiving.add.explain")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={pickFile}
                disabled={reading}
                icon={<FileUp className="h-4 w-4" />}
              >
                {reading
                  ? t("privateGiving.add.reading")
                  : t("privateGiving.add.readReceipt")}
              </Button>
              <Button
                variant="secondary"
                onClick={addManual}
                icon={<FilePlus2 className="h-4 w-4" />}
              >
                {t("privateGiving.add.manual")}
              </Button>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept={RECEIPT_ACCEPT}
              className="sr-only"
              onChange={onFile}
              aria-label={t("privateGiving.add.readReceipt")}
              tabIndex={-1}
            />
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
              {t("privateGiving.add.fileTypes")}
            </p>
            <ErrorMessage code={readError} />
          </Section>
        )}

        <EmailInboxPanel
          decryptInboxEmail={pg.decryptInboxEmail}
          onOpenReceipt={onOpenInboxReceipt}
          onDismissReceipt={onDismissInboxReceipt}
          refreshToken={inboxRefreshToken}
        />

        <GiftRecordList
          records={pg.records}
          onEdit={onEdit}
          onDelete={pg.remove}
        />

        <BackupPanel
          records={pg.records}
          lastBackupAt={pg.vault?.last_backup_at ?? null}
          onBackedUp={pg.markBackedUp}
          onRestore={pg.restore}
        />

        <Section id="pg-device" title={t("privateGiving.device.title")}>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
            {t("privateGiving.device.lockExplain")}
          </p>
          <Button
            variant="secondary"
            onClick={lock}
            icon={<Lock className="h-4 w-4" />}
          >
            {t("privateGiving.device.lock")}
          </Button>
          <hr className="my-5 border-gray-200 dark:border-gray-700" />
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-3">
            {t("privateGiving.device.deleteExplain")}
          </p>
          {confirmDeleteAll ? (
            <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4">
              <label className="flex items-start gap-2 text-sm text-gray-900 dark:text-white mb-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={deleteAllChecked}
                  onChange={toggleDeleteAll}
                />
                <span>
                  {t("privateGiving.device.deleteCheckbox", {
                    count: pg.records.length,
                  })}
                </span>
              </label>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  onClick={deleteAll}
                  disabled={!deleteAllChecked}
                >
                  {t("privateGiving.device.deleteConfirm")}
                </Button>
                <Button variant="ghost" onClick={cancelDeleteAll}>
                  {t("common.cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="danger"
              onClick={askDeleteAll}
              icon={<Trash2 className="h-4 w-4" />}
            >
              {t("privateGiving.device.delete")}
            </Button>
          )}
          <ErrorMessage code={actionError} />
        </Section>
      </>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Link
        to="/give-dashboard"
        className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 mb-4"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t("privateGiving.page.back")}
      </Link>
      <h1 className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
        {t("privateGiving.page.title")}
      </h1>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
        {t("privateGiving.page.subtitle")}
      </p>
      <PrivateRecordsNotice />
      {body}
    </div>
  );
};

export default PrivateGivingPage;
