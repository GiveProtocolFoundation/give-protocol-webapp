import React from "react";
import { useTranslation } from "react-i18next";
import { FOUNDATION_EIN } from "../../supabase/functions/_shared/foundation.ts";
import { isFoundation, PLATFORM_FEE } from "./foundation";

interface GiftDetailsProps {
  charityName: string;
  isFund: boolean;
  /** Estimated card processing cost, or null while there is no amount */
  cardCost: string | null;
}

/**
 * What a donor must be told before giving (Cal. Gov. Code § 12599.9(e)): who
 * receives the gift, when and whether the charity gets it, the fees, and
 * whether it is tax-deductible
 * @param props - Chosen charity or fund, and estimated card cost
 * @returns Section
 */
export const GiftDetails: React.FC<GiftDetailsProps> = ({
  charityName,
  isFund,
  cardCost,
}) => {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby="gift-details"
      className="space-y-2 rounded-md border border-gray-300 bg-gray-50 p-4 text-sm text-gray-800"
    >
      <h2 id="gift-details" className="text-base font-semibold text-gray-900">
        {t("checkout.details.title")}
      </h2>
      <p>{t("checkout.details.recipient", { ein: FOUNDATION_EIN })}</p>
      {!isFoundation(charityName) && (
        <>
          <p>
            {isFund
              ? t("checkout.details.fund")
              : t("checkout.details.recommendation", { charity: charityName })}
          </p>
          <p>{t("checkout.details.ineligible")}</p>
          <p>
            {t("checkout.details.fees", { percent: PLATFORM_FEE })}{" "}
            {cardCost !== null &&
              t("checkout.details.cardCost", { amount: cardCost })}
          </p>
        </>
      )}
      <p>{t("checkout.details.tax")}</p>
    </section>
  );
};
