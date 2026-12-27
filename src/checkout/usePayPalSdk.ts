import { useCallback, useEffect, useState } from "react";
import type { CheckoutConfig } from "./config";
import type { GiftCurrency } from "./gift";
import { createPayPalSdk } from "./paypal/loadSdk";
import type { EligibleMethods, PayPalSdk } from "./paypal/types";

interface SdkState {
  sdk: PayPalSdk | null;
  /** Null until PayPal has answered for the chosen currency */
  eligible: EligibleMethods | null;
  hasFailed: boolean;
  retry: () => void;
}

/**
 * Load PayPal's SDK and ask which methods this donor can use
 * @param config - Settings
 * @param language - Language of the page
 * @param currency - Currency of the gift
 * @param isMonthly - Whether PayPal must save the payment method
 * @returns SDK, eligible methods and a way to try again
 */
export function usePayPalSdk(
  config: CheckoutConfig,
  language: string,
  currency: GiftCurrency,
  isMonthly: boolean,
): SdkState {
  const [sdk, setSdk] = useState<PayPalSdk | null>(null);
  const [answer, setAnswer] = useState<{
    currency: GiftCurrency;
    isMonthly: boolean;
    eligible: EligibleMethods;
  } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(
    /** Load the SDK */
    function loadSdk() {
      let isCurrent = true;
      createPayPalSdk(config, language).then(
        (instance) => isCurrent && setSdk(instance),
        () => isCurrent && setHasFailed(true),
      );
      /** Ignore an answer that comes too late */
      const cancel = (): void => {
        isCurrent = false;
      };
      return cancel;
    },
    [config, language, attempt],
  );

  useEffect(
    /** Ask which methods PayPal offers for this currency */
    function askEligibility() {
      if (!sdk) return undefined;
      let isCurrent = true;
      sdk
        .findEligibleMethods({
          currencyCode: currency,
          paymentFlow: isMonthly ? "VAULT_WITH_PAYMENT" : "ONE_TIME_PAYMENT",
        })
        .then(
          (eligible) =>
            isCurrent && setAnswer({ currency, isMonthly, eligible }),
          () => isCurrent && setHasFailed(true),
        );
      /** Ignore an answer that comes too late */
      const cancel = (): void => {
        isCurrent = false;
      };
      return cancel;
    },
    [sdk, currency, isMonthly, attempt],
  );

  const retry = useCallback(() => {
    setHasFailed(false);
    setSdk(null);
    setAnswer(null);
    setAttempt((count) => count + 1);
  }, []);

  return {
    sdk,
    eligible:
      answer?.currency === currency && answer.isMonthly === isMonthly
        ? answer.eligible
        : null,
    hasFailed,
    retry,
  };
}
