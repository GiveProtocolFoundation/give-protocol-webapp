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
 * @returns SDK, eligible methods and a way to try again
 */
export function usePayPalSdk(
  config: CheckoutConfig,
  language: string,
  currency: GiftCurrency,
): SdkState {
  const [sdk, setSdk] = useState<PayPalSdk | null>(null);
  const [answer, setAnswer] = useState<{
    currency: GiftCurrency;
    eligible: EligibleMethods;
  } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(
    function loadSdk() {
      let isCurrent = true;
      createPayPalSdk(config, language).then(
        (instance) => isCurrent && setSdk(instance),
        () => isCurrent && setHasFailed(true),
      );
      return function cancel() {
        isCurrent = false;
      };
    },
    [config, language, attempt],
  );

  useEffect(
    function askEligibility() {
      if (!sdk) return undefined;
      let isCurrent = true;
      sdk.findEligibleMethods({ currencyCode: currency }).then(
        (eligible) => isCurrent && setAnswer({ currency, eligible }),
        () => isCurrent && setHasFailed(true),
      );
      return function cancel() {
        isCurrent = false;
      };
    },
    [sdk, currency, attempt],
  );

  const retry = useCallback(() => {
    setHasFailed(false);
    setAttempt((count) => count + 1);
  }, []);

  return {
    sdk,
    eligible: answer?.currency === currency ? answer.eligible : null,
    hasFailed,
    retry,
  };
}
