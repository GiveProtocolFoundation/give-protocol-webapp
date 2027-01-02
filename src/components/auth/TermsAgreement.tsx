import React from "react";
import { useTranslation } from "@/hooks/useTranslation";

/**
 * Agreement to the Terms, for use beside the box or button that gives it
 * @returns Sentence with a link to the Terms
 */
export const TermsAgreement: React.FC = () => {
  const { t } = useTranslation();
  return (
    <>
      {t("auth.terms.agree", "I agree to the Terms of Service.")}{" "}
      <a
        href="/legal"
        className="underline hover:text-gray-900 dark:hover:text-gray-100"
        target="_blank"
        rel="noopener noreferrer"
      >
        {t("auth.terms.read", "Read the Terms")}
      </a>
    </>
  );
};
