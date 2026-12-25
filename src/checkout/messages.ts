import { ar } from "./locales/ar";
import { de } from "./locales/de";
import { en } from "./locales/en";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { hi } from "./locales/hi";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { th } from "./locales/th";
import { vi } from "./locales/vi";
import { zhCN } from "./locales/zh-CN";
import { zhTW } from "./locales/zh-TW";

/**
 * Text of the checkout page by language. It is kept apart from the app's
 * translations because the page loads none of the app's code.
 */
export const checkoutMessages = {
  en,
  es,
  de,
  fr,
  ja,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  th,
  vi,
  ko,
  ar,
  hi,
};

export type CheckoutLanguage = keyof typeof checkoutMessages;
