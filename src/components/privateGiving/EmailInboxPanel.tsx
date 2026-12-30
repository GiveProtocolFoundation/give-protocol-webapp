/**
 * Email forwarding alias management and temporary encrypted receipt inbox.
 * Emails are decrypted only in the browser and deleted once confirmed or
 * dismissed. Disabling email import deletes the alias and inbox while keeping
 * confirmed giving records intact.
 * @module components/privateGiving/EmailInboxPanel
 */

import React, { useCallback, useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import { IS_PRIVATE_GIVING_DEV_PREVIEW } from "@/lib/privateGiving/constants";
import {
  createOrRotateReceiptAlias,
  deleteInboxItem,
  disableEmailImport,
  downloadInboxCiphertext,
  formatReceiptAddress,
  getReceiptAlias,
  listReceiptInbox,
  type ReceiptAliasRow,
  type ReceiptInboxRow,
} from "@/lib/privateGiving/emailInboxRepository";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  detectGmailVerification,
  type GmailVerificationInfo,
} from "@/lib/privateGiving/gmailVerification";
import { parseEmail } from "@/lib/privateGiving/receipt/emlParser";
import {
  readReceiptFile,
  type ReadReceipt,
} from "@/lib/privateGiving/receipt/readReceiptFile";
import {
  AliasAddressBar,
  DisableEmailImportSection,
  GmailVerificationBanner,
  TemporaryInboxList,
} from "./EmailInboxPanelParts";
import { ErrorMessage, Section } from "./shared";

interface Props {
  decryptInboxEmail: (
    messageId: string,
    encrypted: Uint8Array,
  ) => Promise<Uint8Array>;
  onOpenReceipt: (read: ReadReceipt, inboxItem: ReceiptInboxRow) => void;
  onDismissReceipt?: (inboxItemId: string) => void;
  refreshToken: number;
}

/** Alias setup, rotation, disable controls, and temporary inbox list */
export const EmailInboxPanel: React.FC<Props> = ({
  decryptInboxEmail,
  onOpenReceipt,
  onDismissReceipt,
  refreshToken,
}) => {
  const { user } = useAuth();
  const { t, language } = useTranslation();
  const [aliasRow, setAliasRow] = useState<ReceiptAliasRow | null>(null);
  const [inbox, setInbox] = useState<ReceiptInboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);
  const [gmailNotice, setGmailNotice] = useState<{
    row: ReceiptInboxRow;
    info: GmailVerificationInfo;
  } | null>(null);

  const userId = user?.id ?? null;

  const loadState = useCallback(async () => {
    if (!userId || IS_PRIVATE_GIVING_DEV_PREVIEW) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [loadedAlias, loadedInbox] = await Promise.all([
        getReceiptAlias(userId),
        listReceiptInbox(userId),
      ]);
      setAliasRow(loadedAlias);
      setInbox(loadedInbox);
    } catch (err) {
      setError(toPrivateGivingError(err, "storage_failed").code);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    loadState().catch(() => {
      // Handled inside loadState
    });
  }, [loadState, refreshToken]);

  const handleCreateOrRotate = useCallback(async () => {
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      const next = await createOrRotateReceiptAlias(userId);
      setAliasRow(next);
      setCopied(false);
    } catch (err) {
      setError(toPrivateGivingError(err, "storage_failed").code);
    } finally {
      setBusy(false);
    }
  }, [userId]);

  const handleCopy = useCallback(async () => {
    if (!aliasRow) return;
    try {
      await navigator.clipboard.writeText(formatReceiptAddress(aliasRow.alias));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [aliasRow]);

  const handleAskDisable = useCallback(() => {
    setConfirmDisable(true);
  }, []);

  const handleCancelDisable = useCallback(() => {
    setConfirmDisable(false);
  }, []);

  const handleConfirmDisable = useCallback(async () => {
    if (!userId) return;
    setBusy(true);
    setError(null);
    try {
      await disableEmailImport(userId);
      setAliasRow(null);
      setInbox([]);
      setGmailNotice(null);
      setConfirmDisable(false);
    } catch (err) {
      setError(toPrivateGivingError(err, "storage_failed").code);
    } finally {
      setBusy(false);
    }
  }, [userId]);

  const handleOpenItem = useCallback(
    async (event: React.MouseEvent<HTMLButtonElement>) => {
      const itemId = event.currentTarget.dataset.id;
      const row = inbox.find((entry) => entry.id === itemId);
      if (!row) return;
      setBusy(true);
      setError(null);
      try {
        const ciphertext = await downloadInboxCiphertext(row.storage_path);
        const rawEmail = await decryptInboxEmail(row.id, ciphertext);
        const parsed = parseEmail(rawEmail);
        const gmailCheck = detectGmailVerification({
          from: parsed.from,
          subject: parsed.subject,
          text: parsed.text || parsed.html,
        });
        if (gmailCheck.isGmailVerification) {
          setGmailNotice({ row, info: gmailCheck });
          return;
        }
        const safeBytes = new Uint8Array(rawEmail);
        const file = new File([safeBytes], "forwarded-receipt.eml", {
          type: "message/rfc822",
        });
        const read = await readReceiptFile(file);
        onOpenReceipt(read, row);
      } catch (err) {
        setError(toPrivateGivingError(err, "file_unreadable").code);
      } finally {
        setBusy(false);
      }
    },
    [decryptInboxEmail, inbox, onOpenReceipt],
  );

  const removeRow = useCallback(
    async (row: ReceiptInboxRow) => {
      setBusy(true);
      setError(null);
      try {
        await deleteInboxItem(row);
        setInbox((current) => current.filter((entry) => entry.id !== row.id));
        if (gmailNotice?.row.id === row.id) {
          setGmailNotice(null);
        }
        onDismissReceipt?.(row.id);
      } catch (err) {
        setError(toPrivateGivingError(err, "storage_failed").code);
      } finally {
        setBusy(false);
      }
    },
    [gmailNotice, onDismissReceipt],
  );

  const handleDismissItem = useCallback(
    async (event: React.MouseEvent<HTMLButtonElement>) => {
      const itemId = event.currentTarget.dataset.id;
      const row = inbox.find((entry) => entry.id === itemId);
      if (!row) return;
      await removeRow(row);
    },
    [inbox, removeRow],
  );

  const handleDismissGmail = useCallback(async () => {
    if (!gmailNotice) return;
    await removeRow(gmailNotice.row);
  }, [gmailNotice, removeRow]);

  if (IS_PRIVATE_GIVING_DEV_PREVIEW) {
    return (
      <Section
        id="pg-email"
        title={t("privateGiving.email.title", "Email forwarding")}
      >
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t(
            "privateGiving.email.devPreviewNote",
            "Email forwarding requires a signed-in live account with the receipt inbox migration enabled.",
          )}
        </p>
      </Section>
    );
  }

  return (
    <Section
      id="pg-email"
      title={t("privateGiving.email.title", "Email forwarding")}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
        {t(
          "privateGiving.email.explain",
          "Forward charity tax receipts to your private address. Incoming emails are encrypted to your vault key and deleted after you confirm or dismiss them (or after 90 days).",
        )}
      </p>

      {gmailNotice && (
        <GmailVerificationBanner
          info={gmailNotice.info}
          onDismiss={handleDismissGmail}
          t={t}
        />
      )}

      {!loading && !aliasRow && (
        <Button
          variant="secondary"
          icon={<Mail className="h-4 w-4" />}
          onClick={handleCreateOrRotate}
          disabled={busy || !userId}
        >
          {t("privateGiving.email.enable", "Create private forwarding address")}
        </Button>
      )}

      {!loading && aliasRow && (
        <div className="space-y-4">
          <AliasAddressBar
            alias={aliasRow.alias}
            copied={copied}
            busy={busy}
            onCopy={handleCopy}
            onRotate={handleCreateOrRotate}
            t={t}
          />
          <DisableEmailImportSection
            confirmDisable={confirmDisable}
            busy={busy}
            onAskDisable={handleAskDisable}
            onConfirmDisable={handleConfirmDisable}
            onCancelDisable={handleCancelDisable}
            t={t}
          />
          <TemporaryInboxList
            inbox={inbox}
            language={language}
            busy={busy}
            onOpen={handleOpenItem}
            onDismiss={handleDismissItem}
            t={t}
          />
        </div>
      )}

      <ErrorMessage code={error} />
    </Section>
  );
};

export default EmailInboxPanel;
