/**
 * Optional browser-redacted TypeSafe / Jev receipt helper for GiftRecordForm.
 *
 * - Hidden completely unless `VITE_ENABLE_PRIVATE_GIVING_JEV === "true"`.
 * - Never runs automatically on file upload or inbox email open.
 * - Redacts donor PII in the browser first, shows the exact redacted text so
 *   the donor can inspect (and optionally remove more text), and requires a
 *   separate affirmative opt-in consent checkbox before sending anything.
 * @module components/privateGiving/JevReceiptHelper
 */

import React, { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import { isPrivateGivingJevEnabled } from "@/lib/privateGiving/constants";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  requestJevSuggestions,
  type RequestJevSuggestionsOptions,
} from "@/lib/privateGiving/receipt/jevClient";
import { MAX_REDACTED_RECEIPT_CHARS } from "@/lib/privateGiving/receipt/jevQuestions";
import type { PrefilledField } from "@/lib/privateGiving/receipt/receiptExtract";
import { redactReceiptText } from "@/lib/privateGiving/receipt/receiptRedact";
import type { GiftRecordV1 } from "@/lib/privateGiving/recordSchema";
import { inputClass, labelClass } from "./format";
import type { TranslateFn } from "./giftRecordFormHelpers";
import { ErrorMessage } from "./shared";

interface CollapsedCalloutProps {
  onOpen: () => void;
  appliedCount: number | null;
  t: TranslateFn;
}

/** Compact opt-in trigger shown before the donor opens the redaction review */
const JevCollapsedCallout: React.FC<CollapsedCalloutProps> = ({
  onOpen,
  appliedCount,
  t,
}) => (
  <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 p-3 text-sm">
    {appliedCount !== null && (
      <p
        role="status"
        className="mb-2 text-sm text-green-800 dark:text-green-300"
      >
        {appliedCount > 0
          ? t("privateGiving.jev.appliedCount", {
              defaultValue:
                "Suggested {{count}} blank field(s) from the redacted text. Please check all highlighted fields before saving.",
              count: appliedCount,
            })
          : t("privateGiving.jev.nothingNew", {
              defaultValue:
                "No additional clear details were found in the redacted text.",
            })}
      </p>
    )}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-gray-600 dark:text-gray-400">
        {t("privateGiving.jev.callout", {
          defaultValue:
            "Need help filling blank fields? Review a redacted copy of this receipt before deciding whether to send it.",
        })}
      </p>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        icon={<Sparkles className="h-4 w-4" />}
        onClick={onOpen}
      >
        {t("privateGiving.jev.openButton", {
          defaultValue: "Get extra help (redacted)",
        })}
      </Button>
    </div>
  </div>
);

interface ReviewPanelProps {
  redactedDraft: string;
  totalRedactions: number;
  consented: boolean;
  busy: boolean;
  error: PrivateGivingErrorCode | null;
  onChangeDraft: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  onToggleConsent: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onSend: () => void;
  onCancel: () => void;
  t: TranslateFn;
}

/** Expanded redaction preview, international-transfer notice, and consent gate */
const JevReviewPanel: React.FC<ReviewPanelProps> = ({
  redactedDraft,
  totalRedactions,
  consented,
  busy,
  error,
  onChangeDraft,
  onToggleConsent,
  onSend,
  onCancel,
  t,
}) => {
  const canSend = consented && !busy && redactedDraft.trim().length > 0;
  const sendLabel = busy
    ? t("privateGiving.jev.sending", { defaultValue: "Checking…" })
    : t("privateGiving.jev.sendButton", {
        defaultValue: "Approve and send redacted text",
      });

  return (
    <div
      role="region"
      aria-labelledby="pg-jev-title"
      className="mb-5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/30 p-4 space-y-3 text-sm"
    >
      <h3
        id="pg-jev-title"
        className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white"
      >
        <ShieldAlert
          className="h-4 w-4 flex-shrink-0 text-blue-700 dark:text-blue-300"
          aria-hidden="true"
        />
        {t("privateGiving.jev.title", {
          defaultValue: "Review redacted receipt before sending",
        })}
      </h3>
      <p className="text-xs text-gray-700 dark:text-gray-300">
        {t("privateGiving.jev.redactionExplain", {
          defaultValue:
            "Your browser removed personal details it detected ({{count}} item(s): names, emails, addresses, phone numbers, card digits, links, and receipt numbers). Check the exact text below and delete anything else you do not want sent.",
          count: totalRedactions,
        })}
      </p>

      <div>
        <label htmlFor="pg-jev-redacted-text" className={labelClass}>
          {t("privateGiving.jev.previewLabel", {
            defaultValue: "Exact redacted text to send",
          })}
        </label>
        <textarea
          id="pg-jev-redacted-text"
          rows={7}
          maxLength={MAX_REDACTED_RECEIPT_CHARS}
          value={redactedDraft}
          onChange={onChangeDraft}
          disabled={busy}
          className={`${inputClass} font-mono text-xs`}
        />
      </div>

      <p className="text-xs text-gray-700 dark:text-gray-300">
        {t("privateGiving.jev.transferNotice", {
          defaultValue:
            "Only the redacted text above is sent through our zero-log relay (without your user ID, IP address, or account details) to our processor TypeSafe (Jev) to suggest draft fields. Remaining charity names may still reflect sensitive beliefs or affiliations, and the text may be processed outside the EEA and UK (including in the US, EU, or Asia-Pacific).",
        })}{" "}
        <Link
          to="/privacy"
          className="text-blue-700 dark:text-blue-300 underline"
        >
          {t("privateGiving.consent.privacyLink", {
            defaultValue: "Privacy Policy",
          })}
        </Link>
      </p>

      <label className="flex items-start gap-2 text-xs text-gray-900 dark:text-white">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={consented}
          disabled={busy}
          onChange={onToggleConsent}
        />
        <span>
          {t("privateGiving.jev.consentCheckbox", {
            defaultValue:
              "I have checked the redacted text above and explicitly consent to sending it to TypeSafe (including processing outside the EEA and UK) to suggest fields for this receipt.",
          })}
        </span>
      </label>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onSend} disabled={!canSend}>
          {sendLabel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onCancel}
          disabled={busy}
        >
          {t("common.cancel", { defaultValue: "Cancel" })}
        </Button>
      </div>

      <ErrorMessage code={error} />
    </div>
  );
};

export interface JevReceiptHelperProps {
  receiptText?: string | null;
  readable: boolean;
  onApplySuggestions: (
    suggested: GiftRecordV1,
    fields: Set<PrefilledField>,
  ) => number;
  requestOptions?: RequestJevSuggestionsOptions;
}

/**
 * Optional feature-flagged redacted receipt helper.
 * @param props - Receipt text, readability flag, and form suggestion callback
 * @returns Helper UI when enabled on a readable receipt, otherwise null
 */
export const JevReceiptHelper: React.FC<JevReceiptHelperProps> = ({
  receiptText,
  readable,
  onApplySuggestions,
  requestOptions,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [redactedDraft, setRedactedDraft] = useState("");
  const [totalRedactions, setTotalRedactions] = useState(0);
  const [consented, setConsented] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  const enabled = isPrivateGivingJevEnabled();

  const donorHints = useMemo(() => {
    const meta = user?.user_metadata as
      { full_name?: unknown; name?: unknown } | undefined;
    const rawName =
      typeof meta?.full_name === "string"
        ? meta.full_name
        : typeof meta?.name === "string"
          ? meta.name
          : null;
    return {
      name: rawName,
      email: typeof user?.email === "string" ? user.email : null,
    };
  }, [user]);

  const handleOpen = useCallback(() => {
    if (!receiptText) return;
    const redacted = redactReceiptText(receiptText, donorHints);
    setRedactedDraft(
      redacted.redactedText.slice(0, MAX_REDACTED_RECEIPT_CHARS),
    );
    setTotalRedactions(redacted.totalRedactions);
    setConsented(false);
    setError(null);
    setOpen(true);
  }, [donorHints, receiptText]);

  const handleCancel = useCallback(() => {
    setOpen(false);
    setConsented(false);
    setError(null);
  }, []);

  const handleChangeDraft = useCallback(
    (event: React.ChangeEvent<HTMLTextAreaElement>) => {
      setRedactedDraft(event.target.value);
      setConsented(false);
    },
    [],
  );

  const handleToggleConsent = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setConsented(event.target.checked);
    },
    [],
  );

  const applySuggestionsRef = React.useRef(onApplySuggestions);
  React.useLayoutEffect(() => {
    applySuggestionsRef.current = onApplySuggestions;
  }, [onApplySuggestions]);

  const runRequest = useCallback(async () => {
    if (!consented || !redactedDraft.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await requestJevSuggestions(redactedDraft, requestOptions);
      const count = applySuggestionsRef.current(
        result.record,
        result.prefilled,
      );
      setAppliedCount(count);
      setOpen(false);
      setConsented(false);
    } catch (err) {
      setError(toPrivateGivingError(err, "jev_unavailable").code);
    } finally {
      setBusy(false);
    }
  }, [consented, redactedDraft, requestOptions]);

  const handleSend = useCallback(() => {
    runRequest().catch(() => {
      // Errors are mapped inside runRequest
    });
  }, [runRequest]);

  if (!enabled || !readable || !receiptText || !receiptText.trim()) {
    return null;
  }

  if (!open) {
    return (
      <JevCollapsedCallout
        onOpen={handleOpen}
        appliedCount={appliedCount}
        t={t}
      />
    );
  }

  return (
    <JevReviewPanel
      redactedDraft={redactedDraft}
      totalRedactions={totalRedactions}
      consented={consented}
      busy={busy}
      error={error}
      onChangeDraft={handleChangeDraft}
      onToggleConsent={handleToggleConsent}
      onSend={handleSend}
      onCancel={handleCancel}
      t={t}
    />
  );
};

export default JevReceiptHelper;
