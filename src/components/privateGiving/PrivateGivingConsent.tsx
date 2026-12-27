/**
 * First-use consent for private giving records.
 * @module components/privateGiving/PrivateGivingConsent
 */

import React, { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { Section } from "./shared";

interface Props {
  onAccept: () => void;
}

/** Explains the feature and asks for explicit consent before first use */
export const PrivateGivingConsent: React.FC<Props> = ({ onAccept }) => {
  const { t } = useTranslation();
  const [agreed, setAgreed] = useState(false);
  const toggle = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setAgreed(e.target.checked),
    [],
  );

  return (
    <Section id="pg-consent" title={t("privateGiving.consent.title")}>
      <p className="text-sm text-gray-700 dark:text-gray-300 mb-3">
        {t("privateGiving.consent.intro")}
      </p>
      <ul className="list-disc ps-5 space-y-2 text-sm text-gray-700 dark:text-gray-300 mb-4">
        <li>{t("privateGiving.consent.pointEncrypted")}</li>
        <li>{t("privateGiving.consent.pointFiles")}</li>
        <li>{t("privateGiving.consent.pointSensitive")}</li>
        <li>{t("privateGiving.consent.pointRecoveryCode")}</li>
        <li>{t("privateGiving.consent.pointNotUsed")}</li>
        <li>{t("privateGiving.consent.pointLookup")}</li>
        <li>{t("privateGiving.consent.pointDelete")}</li>
      </ul>
      <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
        {t("privateGiving.consent.privacyPrefix")}{" "}
        <Link
          to="/privacy"
          className="text-blue-600 dark:text-blue-400 underline"
        >
          {t("privateGiving.consent.privacyLink")}
        </Link>
      </p>
      <label className="flex items-start gap-2 text-sm text-gray-900 dark:text-white mb-4">
        <input
          type="checkbox"
          className="mt-1"
          checked={agreed}
          onChange={toggle}
        />
        <span>{t("privateGiving.consent.checkbox")}</span>
      </label>
      <Button onClick={onAccept} disabled={!agreed}>
        {t("privateGiving.consent.continue")}
      </Button>
    </Section>
  );
};

export default PrivateGivingConsent;
