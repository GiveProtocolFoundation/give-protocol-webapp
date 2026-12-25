import type { CheckoutConfig } from "../config";
import { loadScript } from "./loadScript";
import type { PayPalNamespace, PayPalSdk } from "./types";

const COMPONENTS = ["card-fields", "paypal-payments", "venmo-payments"];

/** PayPal's name for each language of the page */
const LOCALES: Record<string, string> = {
  en: "en-US",
  es: "es-ES",
  de: "de-DE",
  fr: "fr-FR",
  ja: "ja-JP",
  th: "th-TH",
  vi: "vi-VN",
  ko: "ko-KR",
  ar: "ar-EG",
  hi: "hi-IN",
};

/**
 * Find PayPal's name for a language
 * @param language - Language of the page
 * @returns Locale such as "en-US"
 */
export function payPalLocale(language: string): string {
  return LOCALES[language] ?? language;
}

/** Read the global object of PayPal's SDK */
function readPayPal(): PayPalNamespace | undefined {
  return window.paypal;
}

/**
 * Load and set up PayPal's SDK
 * @param config - Settings
 * @param language - Language of the page
 * @returns SDK instance
 */
export async function createPayPalSdk(
  config: CheckoutConfig,
  language: string,
): Promise<PayPalSdk> {
  const paypal = await loadScript({
    src: `${config.payPalOrigin}/web-sdk/v6/core`,
    read: readPayPal,
  });
  return paypal.createInstance({
    clientId: config.payPalClientId,
    components: [
      ...COMPONENTS,
      ...(config.hasGooglePay ? ["googlepay-payments"] : []),
      ...(config.hasApplePay ? ["applepay-payments"] : []),
    ],
    pageType: "checkout",
    locale: payPalLocale(language),
  });
}
