import { describe, it, expect } from "@jest/globals";
import { resources } from "../index";

/**
 * Public copy must not offer what the launch does not include. Give Protocol
 * issues no token, so no language may use the ticker "GIVE". The words checked
 * stay in Latin letters in every translation.
 */
const PUBLIC_KEYS = /^(home|modal\.wallet|modal\.walletLink|auth)\./;
const FORBIDDEN = /\b(GIVE|SBTs?|CEFs?)\b/;

describe("public copy stays within launch scope", () => {
  it.each(Object.keys(resources))("%s promises no token or fund", (code) => {
    const { translation } = (
      resources as Record<string, { translation: Record<string, string> }>
    )[code];
    const offending = Object.entries(translation)
      .filter(([key, text]) => PUBLIC_KEYS.test(key) && FORBIDDEN.test(text))
      .map(([key]) => key);
    expect(offending).toEqual([]);
  });
});
