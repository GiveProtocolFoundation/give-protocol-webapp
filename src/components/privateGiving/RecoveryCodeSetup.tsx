/**
 * Shows a new recovery code once and asks the donor to confirm it.
 * Used when the vault is created and when a lost key is replaced.
 * @module components/privateGiving/RecoveryCodeSetup
 */

import React, { useCallback, useMemo, useState } from "react";
import { Copy, Download, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { downloadTextFile } from "@/lib/privateGiving/backup";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import {
  generateRecoveryCode,
  sameRecoveryCode,
} from "@/lib/privateGiving/recoveryCode";
import { ErrorMessage, Section } from "./shared";
import { inputClass, labelClass } from "./format";

interface Props {
  title: string;
  /** Creates the vault or the new key with the confirmed code */
  onConfirmed: (code: string) => Promise<void>;
  onCancel?: () => void;
}

/** Recovery code display and confirmation */
export const RecoveryCodeSetup: React.FC<Props> = ({
  title,
  onConfirmed,
  onCancel,
}) => {
  const { t } = useTranslation();
  const code = useMemo(() => generateRecoveryCode(), []);
  const [step, setStep] = useState<"show" | "confirm">("show");
  const [stored, setStored] = useState(false);
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [code]);

  const download = useCallback(() => {
    downloadTextFile(
      `${t("privateGiving.recovery.fileHeading")}\n\n${code}\n\n${t("privateGiving.recovery.fileWarning")}\n`,
      "give-protocol-recovery-code.txt",
      "text/plain;charset=utf-8",
    );
  }, [code, t]);

  const toggleStored = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setStored(e.target.checked),
    [],
  );
  const goConfirm = useCallback(() => setStep("confirm"), []);
  const goBack = useCallback(() => setStep("show"), []);
  const onTyped = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setTyped(e.target.value),
    [],
  );

  const submit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!sameRecoveryCode(code, typed)) {
        setError("invalid_recovery_code");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        await onConfirmed(code);
      } catch (err) {
        setError(toPrivateGivingError(err, "storage_failed").code);
        setBusy(false);
      }
    },
    [code, typed, onConfirmed],
  );

  return (
    <Section id="pg-recovery" title={title}>
      {step === "show" ? (
        <>
          <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">
            {t("privateGiving.recovery.explain")}
          </p>
          <div className="flex items-center gap-2 rounded-lg bg-gray-100 dark:bg-gray-900 p-4 mb-3">
            <KeyRound className="h-5 w-5 text-gray-500" aria-hidden="true" />
            <code
              className="font-mono text-base sm:text-lg tracking-wider text-gray-900 dark:text-white break-all"
              aria-label={t("privateGiving.recovery.codeLabel")}
            >
              {code}
            </code>
          </div>
          <div className="flex flex-wrap gap-2 mb-4">
            <Button
              variant="secondary"
              size="sm"
              icon={<Copy className="h-4 w-4" />}
              onClick={copy}
            >
              {copied
                ? t("privateGiving.recovery.copied")
                : t("privateGiving.recovery.copy")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Download className="h-4 w-4" />}
              onClick={download}
            >
              {t("privateGiving.recovery.download")}
            </Button>
          </div>
          <p className="text-sm text-amber-800 dark:text-amber-300 mb-4">
            {t("privateGiving.recovery.warning")}
          </p>
          <label className="flex items-start gap-2 text-sm text-gray-900 dark:text-white mb-4">
            <input
              type="checkbox"
              className="mt-1"
              checked={stored}
              onChange={toggleStored}
            />
            <span>{t("privateGiving.recovery.storedCheckbox")}</span>
          </label>
          <div className="flex gap-2">
            <Button onClick={goConfirm} disabled={!stored}>
              {t("privateGiving.recovery.next")}
            </Button>
            {onCancel && (
              <Button variant="ghost" onClick={onCancel}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="pg-recovery-confirm" className={labelClass}>
            {t("privateGiving.recovery.confirmLabel")}
          </label>
          <input
            id="pg-recovery-confirm"
            className={`${inputClass} font-mono mb-1`}
            value={typed}
            onChange={onTyped}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="characters"
          />
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
            {t("privateGiving.recovery.confirmHelp")}
          </p>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || typed.trim() === ""}>
              {busy
                ? t("privateGiving.recovery.creating")
                : t("privateGiving.recovery.confirm")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={goBack}
              disabled={busy}
            >
              {t("privateGiving.recovery.back")}
            </Button>
          </div>
          <ErrorMessage code={error} />
        </form>
      )}
    </Section>
  );
};

export default RecoveryCodeSetup;
