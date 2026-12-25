import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/Card";
import {
  changeMyGift,
  loadMyGifts,
  type MonthlyGift,
  type MonthlyGiftChange,
} from "@/services/monthlyGiftService";
import { Logger } from "@/utils/logger";
import { MonthlyGiftCard } from "./MonthlyGiftCard";

/**
 * Monthly card and PayPal gifts of the signed-in donor. Needs no wallet, and
 * shows nothing to donors who have none.
 * @returns The gifts, or nothing
 */
export const MonthlyCardGifts: React.FC = () => {
  const { t } = useTranslation();
  const [gifts, setGifts] = useState<MonthlyGift[]>([]);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    /** Load the gifts once */
    const load = async () => {
      try {
        const loaded = await loadMyGifts();
        if (isCurrent) setGifts(loaded);
      } catch (error) {
        Logger.error("Monthly gifts not loaded", { error });
        if (isCurrent) setHasFailed(true);
      }
    };
    load();
    return () => {
      isCurrent = false;
    };
  }, []);

  /** Apply a change and keep a cancelled gift on the page, as confirmation */
  const change = useCallback(
    async (giftId: string, action: MonthlyGiftChange) => {
      const current = await changeMyGift(giftId, action);
      setGifts((previous) =>
        previous.map(
          (gift) =>
            current.find(({ id }) => id === gift.id) ??
            (gift.id === giftId
              ? { ...gift, status: "cancelled", canResume: false }
              : gift),
        ),
      );
    },
    [],
  );

  if (hasFailed) {
    return (
      <p role="alert" className="mb-8 text-red-700 dark:text-red-400">
        {t("monthlyGifts.loadError")}
      </p>
    );
  }
  if (gifts.length === 0) return null;
  return (
    <Card hover={false} className="mb-8">
      <h2 className="p-6 text-xl font-semibold text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-gray-700">
        {t("monthlyGifts.title")}
      </h2>
      <div className="divide-y divide-gray-200 dark:divide-gray-700">
        {gifts.map((gift) => (
          <MonthlyGiftCard key={gift.id} gift={gift} onChange={change} />
        ))}
      </div>
    </Card>
  );
};
