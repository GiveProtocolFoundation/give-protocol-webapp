import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { AGE_AFFIRMATION_COPY } from "@/constants/ageAffirmation";
import { resources } from "@/i18n/resources";
import { chooseLanguage } from "../i18n";
import { type CheckoutLanguage, checkoutMessages } from "../messages";

/**
 * Pretend that the browser prefers these languages
 * @param languages - Language tags
 */
function setBrowserLanguages(...languages: string[]): void {
  jest.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

describe("chooseLanguage", () => {
  afterEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
  });

  it("uses the language picked in the app", () => {
    setBrowserLanguages("de-DE");
    localStorage.setItem("language", "zh-TW");
    expect(chooseLanguage()).toBe("zh-TW");
  });

  it("uses the browser's first supported language otherwise", () => {
    setBrowserLanguages("sv-SE", "es-MX", "en-US");
    expect(chooseLanguage()).toBe("es");
  });

  it("falls back to English", () => {
    setBrowserLanguages("sv-SE");
    expect(chooseLanguage()).toBe("en");
  });
});

describe("checkoutMessages", () => {
  const languages = Object.keys(checkoutMessages) as CheckoutLanguage[];

  it("has no empty text in any language", () => {
    const texts = Object.values(checkoutMessages).flatMap(Object.values);
    expect(texts.every(Boolean)).toBe(true);
  });

  it.each(languages)("fills in the same values in %s as in English", (key) => {
    /** Placeholders of every text */
    /** Lists the placeholders of all texts */
    const placeholders = (messages: Record<string, string>): string[] =>
      Object.entries(messages).map(
        ([name, text]) =>
          `${name}: ${(text.match(/{{\w+}}/g) ?? []).sort().join()}`,
      );
    expect(placeholders(checkoutMessages[key])).toEqual(
      placeholders(checkoutMessages.en),
    );
  });

  it.each(languages)("asks for the approved consent in %s", (key) => {
    expect(checkoutMessages[key]["checkout.consent"]).toBe(
      resources[key].translation["donation.art9Consent.statement"],
    );
  });

  it("uses the approved age confirmation", () => {
    expect(checkoutMessages.en["checkout.age"]).toBe(
      AGE_AFFIRMATION_COPY.positive,
    );
  });
});
