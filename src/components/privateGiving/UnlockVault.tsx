/**
 * Unlock the vault with the recovery code, or replace a lost key.
 * @module components/privateGiving/UnlockVault
 */

import React, { useCallback, useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import {
  toPrivateGivingError,
  type PrivateGivingErrorCode,
} from "@/lib/privateGiving/errors";
import { RecoveryCodeSetup } from "./RecoveryCodeSetup";
import { ErrorMessage, Section } from "./shared";
import { inputClass, labelClass } from "./format";

interface Props {
  onUnlock: (code: string) => Promise<void>;
  onReset: (code: string) => Promise<void>;
}

/** Unlock form, with the lost-code path */
export const UnlockVault: React.FC<Props> = ({ onUnlock, onReset }) => {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PrivateGivingErrorCode | null>(null);
  const [mode, setMode] = useState<"unlock" | "lost" | "reset">("unlock");
  const [understood, setUnderstood] = useState(false);

  const onCode = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setCode(e.target.value),
    [],
  );
  const submit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      try {
        await onUnlock(code);
      } catch (err) {
        setError(toPrivateGivingError(err, "wrong_recovery_code").code);
      } finally {
        setBusy(false);
      }
    },
    [code, onUnlock],
  );
  const showLost = useCallback(() => setMode("lost"), []);
  const showUnlock = useCallback(() => {
    setMode("unlock");
    setUnderstood(false);
  }, []);
  const showReset = useCallback(() => setMode("reset"), []);
  const toggleUnderstood = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setUnderstood(e.target.checked),
    [],
  );

  if (mode === "reset") {
    return (
      <RecoveryCodeSetup
        title={t("privateGiving.reset.newCodeTitle")}
        onConfirmed={onReset}
        onCancel={showUnlock}
      />
    );
  }

  if (mode === "lost") {
    return (
      <Section id="pg-lost" title={t("privateGiving.reset.title")}>
        <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">
          {t("privateGiving.reset.explain")}
        </p>
        <ul className="list-disc ps-5 space-y-1 text-sm text-red-800 dark:text-red-300 mb-4">
          <li>{t("privateGiving.reset.warnDeleted")}</li>
          <li>{t("privateGiving.reset.warnSinceBackup")}</li>
          <li>{t("privateGiving.reset.warnRestore")}</li>
        </ul>
        <label className="flex items-start gap-2 text-sm text-gray-900 dark:text-white mb-4">
          <input
            type="checkbox"
            className="mt-1"
            checked={understood}
            onChange={toggleUnderstood}
          />
          <span>{t("privateGiving.reset.checkbox")}</span>
        </label>
        <div className="flex gap-2">
          <Button variant="danger" onClick={showReset} disabled={!understood}>
            {t("privateGiving.reset.continue")}
          </Button>
          <Button variant="ghost" onClick={showUnlock}>
            {t("common.cancel")}
          </Button>
        </div>
      </Section>
    );
  }

  return (
    <Section id="pg-unlock" title={t("privateGiving.unlock.title")}>
      <p className="text-sm text-gray-700 dark:text-gray-300 mb-4">
        {t("privateGiving.unlock.explain")}
      </p>
      <form onSubmit={submit}>
        <label htmlFor="pg-unlock-code" className={labelClass}>
          {t("privateGiving.unlock.codeLabel")}
        </label>
        <input
          id="pg-unlock-code"
          className={`${inputClass} font-mono mb-4`}
          value={code}
          onChange={onCode}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="characters"
        />
        <div className="flex flex-wrap gap-2 items-center">
          <Button
            type="submit"
            icon={<Lock className="h-4 w-4" />}
            disabled={busy || code.trim() === ""}
          >
            {busy
              ? t("privateGiving.unlock.unlocking")
              : t("privateGiving.unlock.submit")}
          </Button>
          <button
            type="button"
            className="text-sm text-blue-600 dark:text-blue-400 underline"
            onClick={showLost}
          >
            {t("privateGiving.unlock.lostCode")}
          </button>
        </div>
        <ErrorMessage code={error} />
      </form>
    </Section>
  );
};

export default UnlockVault;
