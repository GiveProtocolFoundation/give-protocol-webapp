import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchRecipientName } from "./api";
import { CheckoutForm } from "./CheckoutForm";
import type { CheckoutConfig } from "./config";
import { readGift } from "./gift";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { ReturnPage } from "./ReturnPage";

/** Undefined while loading, null when there is no such charity or fund */
type RecipientName = string | null | undefined;

/**
 * Loads the charity or fund named in the link, then shows the form
 * @param props - Settings
 * @returns Page
 */
const GiftPage: React.FC<{ config: CheckoutConfig }> = ({ config }) => {
  const { t } = useTranslation();
  const gift = useMemo(() => readGift(window.location.search), []);
  const [recipientName, setRecipientName] = useState<RecipientName>(
    gift ? undefined : null,
  );
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(
    /** Look up the name of the charity or fund */
    function loadRecipient() {
      if (!gift) return;
      fetchRecipientName(config, gift.recipient).then(setRecipientName, () =>
        setHasFailed(true),
      );
    },
    [config, gift, attempt],
  );
  const retry = useCallback(() => {
    setHasFailed(false);
    setAttempt((count) => count + 1);
  }, []);

  if (gift && recipientName) {
    return (
      <CheckoutForm
        config={config}
        initialGift={gift}
        charityName={recipientName}
      />
    );
  }
  return (
    <PageFrame title={t("checkout.title")}>
      {hasFailed && (
        <Notice tone="error">
          <p>{t("checkout.charity.failed")}</p>
          <button
            type="button"
            onClick={retry}
            className="mt-2 inline-flex min-h-11 items-center rounded-md px-3 py-2 font-medium underline"
          >
            {t("checkout.tryAgain")}
          </button>
        </Notice>
      )}
      {!hasFailed && recipientName === null && (
        <Notice tone="error">{t("checkout.charity.missing")}</Notice>
      )}
      {!hasFailed && recipientName === undefined && (
        <Notice tone="info">{t("checkout.loading")}</Notice>
      )}
    </PageFrame>
  );
};

/**
 * The page where donors pay
 * @param props - Settings, or null while the page is closed
 * @returns The checkout page
 */
export const CheckoutPage: React.FC<{ config: CheckoutConfig | null }> = ({
  config,
}) => {
  const { t } = useTranslation();
  if (!config) {
    return (
      <PageFrame title={t("checkout.title")}>
        <Notice tone="info">
          {t("checkout.closed")} {t("checkout.notCharged")}
        </Notice>
      </PageFrame>
    );
  }
  return window.location.pathname.startsWith("/checkout/return") ? (
    <ReturnPage config={config} />
  ) : (
    <GiftPage config={config} />
  );
};
