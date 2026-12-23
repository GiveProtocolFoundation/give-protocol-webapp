import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { checkoutMessages, type CheckoutLanguage } from "./messages";

const LANGUAGES = Object.keys(checkoutMessages) as CheckoutLanguage[];

/**
 * Find a supported language for a language tag
 * @param tag - Language tag such as "es-MX"
 * @returns The language, or undefined when it is not supported
 */
function matchLanguage(tag: string): CheckoutLanguage | undefined {
  const [primary] = tag.split("-");
  return (
    LANGUAGES.find((language) => language === tag) ??
    LANGUAGES.find((language) => language.split("-")[0] === primary)
  );
}

/**
 * Choose the language: the one picked in the app, else the browser's. The
 * phone apps open this page in a browser that has no stored choice.
 * @returns Supported language
 */
export function chooseLanguage(): CheckoutLanguage {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem("language");
  } catch {
    // Storage can be blocked; the browser's languages still work.
  }
  for (const tag of [stored, ...navigator.languages]) {
    const language = tag ? matchLanguage(tag) : null;
    if (language) return language;
  }
  return "en";
}

/** Set up the translations of the checkout page */
export function initCheckoutI18n(): void {
  const language = chooseLanguage();
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  i18n.use(initReactI18next).init({
    resources: Object.fromEntries(
      Object.entries(checkoutMessages).map(([key, translation]) => [
        key,
        { translation },
      ]),
    ),
    lng: language,
    fallbackLng: "en",
    keySeparator: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
}
