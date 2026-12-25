import React, { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import type {
  MonthlyGift,
  MonthlyGiftChange,
} from "@/services/monthlyGiftService";
import { minorToMajor } from "@/utils/fiatAmounts";

interface MonthlyGiftCardProps {
  gift: MonthlyGift;
  /** Cancels or restarts the gift; rejects when that failed */
  onChange: (giftId: string, action: MonthlyGiftChange) => Promise<void>;
}

/**
 * Write an amount in the donor's language
 * @param gift - Monthly gift
 * @param language - Language of the page
 * @returns For example "$25.00"
 */
function formatAmount(gift: MonthlyGift, language: string): string {
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: gift.currency,
  }).format(minorToMajor(gift.totalMinor, gift.currency));
}

/**
 * Write a date in the donor's language. Payment dates are kept in UTC.
 * @param date - ISO 8601 date
 * @param language - Language of the page
 * @returns For example "January 24, 2027"
 */
function formatDay(date: string, language: string): string {
  return new Date(date).toLocaleDateString(language, {
    dateStyle: "long",
    timeZone: "UTC",
  });
}

/**
 * Choose the sentence that says what happens next
 * @param gift - Monthly gift
 * @returns Translation key and the date it needs
 */
function describeStatus(gift: MonthlyGift): { key: string; date?: string } {
  if (gift.status === "cancelled") return { key: "monthlyGifts.cancelled" };
  if (gift.status === "awaiting_token") return { key: "monthlyGifts.waiting" };
  if (gift.status === "paused") {
    return {
      key: gift.canResume ? "monthlyGifts.paused" : "monthlyGifts.pausedNew",
    };
  }
  if (gift.retryAt) return { key: "monthlyGifts.retry", date: gift.retryAt };
  return { key: "monthlyGifts.next", date: gift.nextChargeAt ?? undefined };
}

/**
 * Name the payment method
 * @param gift - Monthly gift
 * @returns For example "VISA •••• 1111"
 */
function describeMethod(gift: MonthlyGift): string {
  if (gift.paymentMethod === "paypal") return "PayPal";
  return [gift.cardBrand, gift.cardLastFour && `•••• ${gift.cardLastFour}`]
    .filter(Boolean)
    .join(" ");
}

/**
 * One monthly gift, with buttons to cancel it or start it again
 * @param props - Gift and change handler
 * @returns The gift
 */
export const MonthlyGiftCard: React.FC<MonthlyGiftCardProps> = ({
  gift,
  onChange,
}) => {
  const { t, i18n } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const language = i18n.language || "en";
  const { key, date } = describeStatus(gift);

  /** Run a change and show a problem on the card */
  const run = useCallback(
    async (action: MonthlyGiftChange) => {
      setIsBusy(true);
      setHasFailed(false);
      try {
        await onChange(gift.id, action);
        setIsAsking(false);
      } catch {
        setHasFailed(true);
      } finally {
        setIsBusy(false);
      }
    },
    [gift.id, onChange],
  );
  /** Ask before cancelling */
  const ask = useCallback(() => setIsAsking(true), []);
  /** Close the question */
  const keep = useCallback(() => setIsAsking(false), []);
  /** Cancel the gift */
  const cancel = useCallback(() => run("cancel"), [run]);
  /** Start the paused gift again */
  const resume = useCallback(() => run("resume"), [run]);

  return (
    <article className="p-6 space-y-3">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
        {gift.recipient}
      </h3>
      <p className="text-gray-700 dark:text-gray-300">
        {t("monthlyGifts.amount", { amount: formatAmount(gift, language) })}
        {" · "}
        {describeMethod(gift)}
      </p>
      <p className="text-sm text-gray-600 dark:text-gray-400" role="status">
        {t(key, { date: date ? formatDay(date, language) : "" })}
        {gift.isPaymentUnderway && ` ${t("monthlyGifts.underway")}`}
      </p>
      {hasFailed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {t("monthlyGifts.error")}
        </p>
      )}
      {isAsking && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="w-full text-gray-900 dark:text-gray-100">
            {t("monthlyGifts.confirm")}
          </p>
          <Button variant="danger" size="sm" onClick={cancel} disabled={isBusy}>
            {t("monthlyGifts.confirmYes")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={keep}
            disabled={isBusy}
          >
            {t("monthlyGifts.keep")}
          </Button>
        </div>
      )}
      {!isAsking && gift.status !== "cancelled" && (
        <div className="flex flex-wrap gap-3">
          {gift.canResume && (
            <Button size="sm" onClick={resume} disabled={isBusy}>
              {t("monthlyGifts.resume")}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={ask} disabled={isBusy}>
            {t("monthlyGifts.cancel")}
          </Button>
        </div>
      )}
    </article>
  );
};
