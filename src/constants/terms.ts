/**
 * Version of the Terms and Conditions shown at /legal. Stored with every
 * acceptance, so it must change whenever their text changes: terms.test.tsx
 * fails until both are updated. A new version also needs a row in
 * terms_versions, or nobody can pay or be recorded. It is the date of the last change, which can be
 * later than the effective date printed on the page.
 */
export const TERMS_VERSION = "2026-12-31";

/** Which Terms a person agreed to, and the language of the page they saw */
export interface TermsAcceptance {
  version: string;
  locale: string;
}

/**
 * Describe an acceptance of the current Terms
 * @param locale - Language of the page
 * @returns Version and language
 */
export function acceptCurrentTerms(locale = "en"): TermsAcceptance {
  return { version: TERMS_VERSION, locale };
}
