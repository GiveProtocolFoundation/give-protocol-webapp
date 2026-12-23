import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { CheckoutPage } from "../CheckoutPage";
import { chooseLanguage } from "../i18n";
import { checkoutMessages } from "../messages";

/**
 * Pretend that the browser prefers these languages
 * @param languages - Language tags
 */
function setBrowserLanguages(...languages: string[]): void {
  jest.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

describe("CheckoutPage", () => {
  it("has a heading and a way back", () => {
    render(<CheckoutPage />);
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("/");
  });
});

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
  it("has no empty text in any language", () => {
    const texts = Object.values(checkoutMessages).flatMap(Object.values);
    expect(texts.every(Boolean)).toBe(true);
  });
});
