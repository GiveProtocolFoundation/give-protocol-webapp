import React, { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CheckoutConfig } from "./config";
import { formatMoney } from "./gift";
import { Notice } from "./Notice";
import { PageFrame } from "./PageFrame";
import { type Settlement, settlePayment } from "./settlePayment";
import type { StoredOrder } from "./storedOrders";

interface PaymentOutcomeProps {
  config: CheckoutConfig;
  order: StoredOrder;
  /** The outcome known so far */
  settlement: Settlement;
}

/**
 * Format the day of the next payment. Days are counted in UTC, as the server
 * does.
 * @param isoTime - Time from the server
 * @param language - Language of the page
 * @returns For example "January 24, 2027"
 */
function formatDay(isoTime: string, language: string): string {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(isoTime));
}

/**
 * Tells the donor what became of the payment
 * @param props - Settings, order and outcome
 * @returns Page
 */
export const PaymentOutcome: React.FC<PaymentOutcomeProps> = ({
  config,
  order,
  settlement,
}) => {
  const { t, i18n } = useTranslation();
  const [current, setCurrent] = useState(settlement);
  const [isChecking, setIsChecking] = useState(false);

  const checkAgain = useCallback(async () => {
    setIsChecking(true);
    setCurrent(await settlePayment(config, order));
    setIsChecking(false);
  }, [config, order]);

  if (current.status === "recorded") {
    return (
      <PageFrame title={t("checkout.done.title")}>
        <Notice tone="info">
          <p>
            {t("checkout.done.received", {
              amount: formatMoney(
                current.totalMinor,
                current.currency,
                i18n.language,
              ),
              charity: order.charityName,
            })}
          </p>
          <p className="mt-2">{t("checkout.done.receipt")}</p>
          {current.monthly && (
            <p className="mt-2">
              {current.monthly.status === "active"
                ? t("checkout.done.monthly", {
                    date: formatDay(
                      current.monthly.nextChargeAt,
                      i18n.language,
                    ),
                  })
                : t("checkout.done.monthlyPending")}
            </p>
          )}
        </Notice>
      </PageFrame>
    );
  }
  if (current.status === "failed") {
    return (
      <PageFrame title={t("checkout.failed.title")}>
        <Notice tone="error">
          {t(`checkout.problem.${current.reason}`)} {t("checkout.notCharged")}
        </Notice>
        <a
          href={order.formUrl}
          className="block rounded-md bg-emerald-700 px-5 py-3 text-center font-medium text-white hover:bg-emerald-800"
        >
          {t("checkout.tryAgain")}
        </a>
      </PageFrame>
    );
  }
  return (
    <PageFrame title={t("checkout.pending.title")}>
      <Notice tone="info">{t("checkout.pending.text")}</Notice>
      <button
        type="button"
        onClick={checkAgain}
        disabled={isChecking}
        className="w-full rounded-md border border-emerald-700 px-5 py-3 font-medium text-emerald-800 disabled:opacity-60"
      >
        {isChecking ? t("checkout.busy") : t("checkout.pending.check")}
      </button>
    </PageFrame>
  );
};
