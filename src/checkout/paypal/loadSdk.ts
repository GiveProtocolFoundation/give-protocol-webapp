import type { CheckoutConfig } from "../config";
import type { PayPalNamespace, PayPalSdk } from "./types";

const TIMEOUT_MS = 15_000;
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

let script: Promise<PayPalNamespace> | null = null;

/**
 * Add PayPal's script to the page
 * @param origin - PayPal's live or sandbox site
 * @returns The SDK's global object
 */
function addScript(origin: string): Promise<PayPalNamespace> {
  /** Add the script and wait for it */
  const load = (
    resolve: (paypal: PayPalNamespace) => void,
    reject: (error: Error) => void,
  ): void => {
    const element = document.createElement("script");
    /** Treat a script that takes too long as failed */
    const giveUp = (): void => {
      element.dispatchEvent(new Event("error"));
    };
    const timer = setTimeout(giveUp, TIMEOUT_MS);
    /** Remove the script so that the next attempt starts clean */
    const fail = (): void => {
      clearTimeout(timer);
      element.remove();
      reject(new Error("PayPal could not be loaded"));
    };
    /** Hand over the SDK once it is there */
    const finish = (): void => {
      clearTimeout(timer);
      if (window.paypal) resolve(window.paypal);
      else fail();
    };
    element.src = `${origin}/web-sdk/v6/core`;
    element.async = true;
    element.onload = finish;
    element.onerror = fail;
    document.head.appendChild(element);
  };
  return new Promise(load);
}

/**
 * Load PayPal's SDK once per page; a failed load may be tried again
 * @param origin - PayPal's live or sandbox site
 * @returns The SDK's global object
 */
async function loadScript(origin: string): Promise<PayPalNamespace> {
  script ??= addScript(origin);
  try {
    return await script;
  } catch (error) {
    script = null;
    throw error;
  }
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
  const paypal = await loadScript(config.payPalOrigin);
  return paypal.createInstance({
    clientId: config.payPalClientId,
    components: COMPONENTS,
    pageType: "checkout",
    locale: LOCALES[language] ?? language,
  });
}
