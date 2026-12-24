import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CheckoutConfig } from "./config";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { PaymentOutcome } from "./PaymentOutcome";
import { type Settlement, settlePayment } from "./settlePayment";
import { findOrder } from "./storedOrders";

/**
 * Where PayPal sends donors who paid on its own page. The order comes from the
 * address, its secret token from this browser.
 * @param props - Settings
 * @returns Page
 */
export const ReturnPage: React.FC<{ config: CheckoutConfig }> = ({
  config,
}) => {
  const { t } = useTranslation();
  const { order, isCancelled } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      order: findOrder(params.get("token") ?? ""),
      isCancelled: params.has("cancelled"),
    };
  }, []);
  const [settlement, setSettlement] = useState<Settlement | null>(null);

  useEffect(
    /** Take the payment that the donor approved */
    function settle() {
      if (order && !isCancelled) {
        settlePayment(config, order).then(setSettlement);
      }
    },
    [config, order, isCancelled],
  );

  if (isCancelled) {
    return (
      <PageFrame title={t("checkout.failed.title")}>
        <Notice tone="info">
          {t("checkout.problem.cancelled")} {t("checkout.notCharged")}
        </Notice>
        {order && (
          <a
            href={order.formUrl}
            className="block rounded-md bg-emerald-700 px-5 py-3 text-center font-medium text-white hover:bg-emerald-800"
          >
            {t("checkout.tryAgain")}
          </a>
        )}
      </PageFrame>
    );
  }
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
