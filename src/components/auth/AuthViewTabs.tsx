import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "@/hooks/useTranslation";

interface AuthViewTabsProps {
  activeTab: "signin" | "signup";
}

const ACTIVE_TAB_CLASS =
  "min-h-[44px] flex items-center justify-center pb-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 border-b-2 border-emerald-600 dark:border-emerald-400 text-center";
const INACTIVE_TAB_CLASS =
  "min-h-[44px] flex items-center justify-center pb-2 text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-emerald-700 dark:hover:text-emerald-300 border-b-2 border-transparent hover:border-emerald-200 dark:hover:border-emerald-800 text-center transition-colors";

/** Top-level navigation tabs switching between Sign In and Create Account. */
export const AuthViewTabs: React.FC<AuthViewTabsProps> = ({ activeTab }) => {
  const { t } = useTranslation();
  const location = useLocation();

  return (
    <nav
      aria-label={t("auth.login")}
      className="grid grid-cols-2 border-b border-gray-200 dark:border-gray-800 mb-6 -mt-1"
    >
      {activeTab === "signin" ? (
        <span aria-current="page" className={ACTIVE_TAB_CLASS}>
          {t("auth.login")}
        </span>
      ) : (
        <Link to="/auth" state={location.state} className={INACTIVE_TAB_CLASS}>
          {t("auth.login")}
        </Link>
      )}

      {activeTab === "signup" ? (
        <span aria-current="page" className={ACTIVE_TAB_CLASS}>
          {t("auth.register")}
        </span>
      ) : (
        <Link
          to="/auth/signup"
          state={location.state}
          className={INACTIVE_TAB_CLASS}
        >
          {t("auth.register")}
        </Link>
      )}
    </nav>
  );
};
