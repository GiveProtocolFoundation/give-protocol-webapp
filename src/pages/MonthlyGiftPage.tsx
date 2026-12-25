import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MonthlyGiftCard } from "@/components/donor/MonthlyGiftCard";
import { Card } from "@/components/ui/Card";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import {
  changeLinkedGift,
  loadLinkedGift,
  type MonthlyGift,
  type MonthlyGiftChange,
} from "@/services/monthlyGiftService";
import {
  readMonthlyGiftToken,
  takeMonthlyGiftToken,
} from "@/utils/monthlyGiftToken";

/**
 * Page behind the links in monthly gift emails. Needs no account. Opening it
 * changes nothing, because mail programs open links to check them.
 * @returns The gift with its buttons, or why it cannot be shown
 */
const MonthlyGiftPage: React.FC = () => {
  const { t } = useTranslation();
  const [token, setToken] = useState(readMonthlyGiftToken);
  const [gift, setGift] = useState<MonthlyGift | null>(null);
  const [hasFailed, setHasFailed] = useState(!token);

  useEffect(() => {
    /** Switch to another link that was pasted into the same tab */
    const openLink = () => {
      takeMonthlyGiftToken();
      setToken(readMonthlyGiftToken());
    };
    window.addEventListener("hashchange", openLink);
    return () => window.removeEventListener("hashchange", openLink);
  }, []);

  useEffect(() => {
    setGift(null);
    setHasFailed(!token);
    if (!token) return undefined;
    let isCurrent = true;
    /** Load the gift of the link */
    const load = async () => {
      try {
        const [loaded] = await loadLinkedGift(token);
        if (!isCurrent) return;
        setGift(loaded ?? null);
        setHasFailed(!loaded);
      } catch {
        if (isCurrent) setHasFailed(true);
      }
    };
    load();
    return () => {
      isCurrent = false;
    };
  }, [token]);

  /** Apply a change and show the result */
  const change = useCallback(
    async (_giftId: string, action: MonthlyGiftChange) => {
      const [changed] = await changeLinkedGift(token ?? "", action);
      setGift(changed);
    },
    [token],
  );

  return (
    <div className="max-w-xl mx-auto px-4 py-12">
      <h1 className="mb-6 text-3xl font-bold text-gray-900 dark:text-gray-100">
        {t("monthlyGifts.pageTitle")}
      </h1>
      {hasFailed && (
        <p role="alert" className="text-gray-700 dark:text-gray-300">
          {t("monthlyGifts.linkError")}
        </p>
      )}
      {!hasFailed && !gift && <LoadingSpinner size="lg" />}
      {gift && (
        <Card hover={false}>
          <MonthlyGiftCard gift={gift} onChange={change} />
        </Card>
      )}
    </div>
  );
};

export default MonthlyGiftPage;
