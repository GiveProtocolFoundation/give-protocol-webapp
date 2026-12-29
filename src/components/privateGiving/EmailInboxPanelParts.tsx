/**
 * Presentational subcomponents for EmailInboxPanel.
 * Split out to keep JSX tree depth shallow and cyclomatic complexity low.
 * @module components/privateGiving/EmailInboxPanelParts
 */

import React from "react";
import { Copy, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  formatReceiptAddress,
  type ReceiptInboxRow,
} from "@/lib/privateGiving/emailInboxRepository";
import type { GmailVerificationInfo } from "@/lib/privateGiving/gmailVerification";
import { formatIsoDate } from "./format";

export type TranslateFn = (key: string, fallback?: string) => string;

/**
 * Format byte size concisely for inbox list display
 * @param bytes - Size of raw email in bytes
 * @returns Human-readable KB or MB string
 */
function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface GmailVerificationBannerProps {
  info: GmailVerificationInfo;
  onDismiss: () => void;
  t: TranslateFn;
}

/** Display card for a decrypted Gmail forwarding verification email */
export const GmailVerificationBanner: React.FC<GmailVerificationBannerProps> = ({
  info,
  onDismiss,
  t,
}) => (
  <div className="mb-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-3 text-sm text-blue-900 dark:text-blue-100 space-y-2">
    <p className="font-medium">
      {t(
        "privateGiving.email.gmailTitle",
        "Gmail auto-forwarding verification",
      )}
    </p>
    {info.code && (
      <p>
        {t("privateGiving.email.gmailCode", "Confirmation code:")}{" "}
        <code className="font-mono font-semibold">{info.code}</code>
      </p>
    )}
    {info.link && (
      <p>
        <a
          href={info.link}
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-medium"
        >
          {t("privateGiving.email.gmailLink", "Open confirmation link")}
        </a>
      </p>
    )}
    <Button size="sm" variant="secondary" onClick={onDismiss}>
      {t("privateGiving.email.dismiss", "Dismiss")}
    </Button>
  </div>
);

interface AliasAddressBarProps {
  alias: string;
  copied: boolean;
  busy: boolean;
  onCopy: () => void;
  onRotate: () => void;
  t: TranslateFn;
}

/** Displays the active forwarding email address with copy and rotate actions */
export const AliasAddressBar: React.FC<AliasAddressBarProps> = ({
  alias,
  copied,
  busy,
  onCopy,
  onRotate,
  t,
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <code className="rounded bg-gray-100 dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-gray-100 break-all">
      {formatReceiptAddress(alias)}
    </code>
    <Button
      size="sm"
      variant="secondary"
      icon={<Copy className="h-4 w-4" />}
      onClick={onCopy}
    >
      {copied
        ? t("privateGiving.recovery.copied", "Copied")
        : t("privateGiving.recovery.copy", "Copy")}
    </Button>
    <Button
      size="sm"
      variant="ghost"
      icon={<RefreshCw className="h-4 w-4" />}
      onClick={onRotate}
      disabled={busy}
    >
      {t("privateGiving.email.rotate", "Rotate address")}
    </Button>
  </div>
);

interface DisableEmailImportSectionProps {
  confirmDisable: boolean;
  busy: boolean;
  onAskDisable: () => void;
  onConfirmDisable: () => void;
  onCancelDisable: () => void;
  t: TranslateFn;
}

/** Toggle and confirmation box for turning off email import */
export const DisableEmailImportSection: React.FC<
  DisableEmailImportSectionProps
> = ({
  confirmDisable,
  busy,
  onAskDisable,
  onConfirmDisable,
  onCancelDisable,
  t,
}) => {
  if (!confirmDisable) {
    return (
      <Button
        size="sm"
        variant="ghost"
        icon={<Trash2 className="h-4 w-4" />}
        onClick={onAskDisable}
        disabled={busy}
      >
        {t("privateGiving.email.disable", "Turn off email import")}
      </Button>
    );
  }

  return (
    <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-3 text-sm text-red-900 dark:text-red-100 space-y-2">
      <p>
        {t(
          "privateGiving.email.disableConfirm",
          "Turning off email import deletes your forwarding address and any unopened inbox emails. Your confirmed giving records stay saved.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="danger"
          onClick={onConfirmDisable}
          disabled={busy}
        >
          {t(
            "privateGiving.email.disableConfirmButton",
            "Turn off and delete inbox",
          )}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={onCancelDisable}
          disabled={busy}
        >
          {t("common.cancel", "Cancel")}
        </Button>
      </div>
    </div>
  );
};

interface InboxItemRowProps {
  item: ReceiptInboxRow;
  language: string;
  busy: boolean;
  onOpen: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onDismiss: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** One unopened encrypted email row in the temporary inbox */
const InboxItemRow: React.FC<InboxItemRowProps> = ({
  item,
  language,
  busy,
  onOpen,
  onDismiss,
  t,
}) => (
  <li className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
    <span className="text-gray-800 dark:text-gray-200">
      {formatIsoDate(item.received_at, language)} ·{" "}
      {formatFileSize(item.size_bytes)} ·{" "}
      {t("privateGiving.email.expires", "expires")}{" "}
      {formatIsoDate(item.expires_at, language)}
    </span>
    <span className="flex gap-2">
      <Button
        size="sm"
        variant="secondary"
        data-id={item.id}
        onClick={onOpen}
        disabled={busy}
      >
        {t("privateGiving.email.open", "Open")}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        data-id={item.id}
        onClick={onDismiss}
        disabled={busy}
      >
        {t("privateGiving.email.dismiss", "Dismiss")}
      </Button>
    </span>
  </li>
);

interface TemporaryInboxListProps {
  inbox: ReceiptInboxRow[];
  language: string;
  busy: boolean;
  onOpen: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onDismiss: (event: React.MouseEvent<HTMLButtonElement>) => void;
  t: TranslateFn;
}

/** Heading and list of unopened encrypted inbox emails */
export const TemporaryInboxList: React.FC<TemporaryInboxListProps> = ({
  inbox,
  language,
  busy,
  onOpen,
  onDismiss,
  t,
}) => (
  <div>
    <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-2">
      {t("privateGiving.email.inboxHeading", "Temporary inbox")} ({inbox.length}
      )
    </h3>
    {inbox.length === 0 ? (
      <p className="text-sm text-gray-600 dark:text-gray-400">
        {t(
          "privateGiving.email.inboxEmpty",
          "No unopened emailed receipts waiting.",
        )}
      </p>
    ) : (
      <ul className="divide-y divide-gray-200 dark:divide-gray-700">
        {inbox.map((item) => (
          <InboxItemRow
            key={item.id}
            item={item}
            language={language}
            busy={busy}
            onOpen={onOpen}
            onDismiss={onDismiss}
            t={t}
          />
        ))}
      </ul>
    )}
  </div>
);
