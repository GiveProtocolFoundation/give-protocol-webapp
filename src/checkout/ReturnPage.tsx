import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CheckoutConfig } from "./config";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { PaymentOutcome } from "./PaymentOutcome";
import { type Settlement, settlePayment } from "./settlePayment";
import { findOrder } from "./storedOrders";

/**
 * Outcome of a payment after the page is reloaded. The payment comes from the
 * address, its secret token from this browser.
 * @param props - Settings
 * @returns Page
 */
export const ReturnPage: React.FC<{ config: CheckoutConfig }> = ({
  config,
}) => {
  const { t } = useTranslation();
  const order = useMemo(
    () =>
      findOrder(new URLSearchParams(window.location.search).get("order") ?? ""),
    [],
  );
  const [settlement, setSettlement] = useState<Settlement | null>(null);

  useEffect(
    /** Ask what became of the payment */
    function settle() {
      if (order) settlePayment(config, order).then(setSettlement);
    },
    [config, order],
  );

  if (!order) {
    return (
      <PageFrame title={t("checkout.unknown.title")}>
        <Notice tone="info">{t("checkout.unknown.text")}</Notice>
      </PageFrame>
    );
  }
  if (!settlement) {
    return (
      <PageFrame title={t("checkout.title")}>
        <Notice tone="info">{t("checkout.busy")}</Notice>
      </PageFrame>
    );
  }
  return (
    <PaymentOutcome config={config} order={order} settlement={settlement} />
  );
};
