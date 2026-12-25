import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "@/i18n/resources/en";

/** Show the English texts in a test, instead of their keys */
export async function loadEnglishText(): Promise<void> {
  await i18next.use(initReactI18next).init({
    lng: "en",
    resources: { en },
    interpolation: { escapeValue: false },
  });
}
