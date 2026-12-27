/**
 * Small shared pieces of the private giving page.
 * @module components/privateGiving/shared
 */

import React, { useCallback, useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import type { PrivateGivingErrorCode } from "@/lib/privateGiving/errors";

const HIDE_STANDING_NOTICE_KEY = "gp-private-giving-hide-standing-notice";

/** Read whether the donor chose to hide the standing notice */
function readStandingNoticeHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_STANDING_NOTICE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Card frame used by every section of the page */
export const Section: React.FC<{
  title?: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}> = ({ title, children, className = "", id }) => (
  <section
    id={id}
    aria-labelledby={title && id ? `${id}-title` : undefined}
    className={`rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 mb-6 ${className}`}
  >
    {title && (
      <h2
        id={id ? `${id}-title` : undefined}
        className="text-base font-semibold text-gray-900 dark:text-white mb-3"
      >
        {title}
      </h2>
    )}
    {children}
  </section>
);

/** The standing notice shown on the page, collapsible after first reading */
export const PrivateRecordsNotice: React.FC = () => {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState<boolean>(readStandingNoticeHidden);

  const hide = useCallback(() => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_STANDING_NOTICE_KEY, "1");
    } catch {
      // Non-fatal: still hidden for this view
    }
  }, []);

  const show = useCallback(() => {
    setHidden(false);
    try {
      localStorage.removeItem(HIDE_STANDING_NOTICE_KEY);
    } catch {
      // Non-fatal: still shown for this view
    }
  }, []);

  if (hidden) {
    return (
      <div className="mb-4">
        <button
          type="button"
          onClick={show}
          className="inline-flex items-center gap-1.5 text-xs text-blue-700 dark:text-blue-300 hover:underline"
        >
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          {t("privateGiving.notice.show")}
        </button>
      </div>
    );
  }

  return (
    <div
      role="note"
      className="flex gap-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 p-4 mb-6 text-sm text-blue-900 dark:text-blue-100"
    >
      <ShieldCheck
        className="h-5 w-5 flex-shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <div className="flex-1 min-w-0">
        <p className="font-medium">{t("privateGiving.notice.standing")}</p>
        <p className="mt-1 text-blue-800 dark:text-blue-200">
          {t("privateGiving.notice.encrypted")}
        </p>
      </div>
      <button
        type="button"
        onClick={hide}
        aria-label={t("privateGiving.notice.hide")}
        title={t("privateGiving.notice.hide")}
        className="self-start inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/40"
      >
        <X className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">
          {t("privateGiving.notice.hide")}
        </span>
      </button>
    </div>
  );
};

/** An error message for a code; never shows user data */
export const ErrorMessage: React.FC<{
  code: PrivateGivingErrorCode | null;
}> = ({ code }) => {
  const { t } = useTranslation();
  if (!code) return null;
  return (
    <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">
      {t(`privateGiving.error.${code}`)}
    </p>
  );
};
