import { resources } from "../index";

/**
 * Cross-language key parity CI test.
 *
 * Ensures every non-English language file contains the same translation keys
 * as the authoritative English source (`en.ts`). Prevents silent translation
 * coverage regressions when new keys are added to `en.ts`.
 *
 * @see GIV-265
 */

const LANGUAGE_CODES = [
  "es",
  "de",
  "fr",
  "ja",
  "zh-CN",
  "zh-TW",
  "th",
  "vi",
  "ko",
  "ar",
  "hi",
] as const;

/**
 * Keys in en.ts that have not yet been translated to non-English languages.
 * GIV-279: Platform News admin CRUD keys — translations pending.
 * GIV-286: Charity wallet tier keys — translations pending.
 * GIV-415: Admin audit trail view_pii keys — translations pending.
 * GIV-495: Volunteer consent legal paragraphs — intentionally English-only per board
 *   decision 2026-06-20. GDPR Art. 6(1)(b) citations and erasure/objection rights
 *   require precise legal language; English is the operative legal text for all locales.
 *   Governing-language notice added to ConsentForm.tsx and VolunteerApplicationForm.tsx.
 *   If professional legal translations are commissioned, remove from this allowlist and
 *   add translated strings to each locale file.
 */
const KNOWN_UNTRANSLATED_KEYS = new Set<string>([
  // GIV-841: AdminErrorPanel titles for charity/donation pages
  "admin.error.charities",
  "admin.error.donations",
  // GIV-495: volunteer consent legal paragraphs — English-only operative text (board-approved 2026-06-20)
  "volunteer.understanding.item1",
  "volunteer.understanding.item2",
  "volunteer.understanding.item3",
  "volunteer.understanding.item4",
  "volunteer.understanding.item5",
  "volunteer.understanding.item6Before",
  "volunteer.understanding.item6After",
  // GIV-841: admin error panel titles — translations pending
  "admin.error.charities",
  "admin.error.donations",
  // GIV-894: divider label for password section — translations pending
  "common.or",
  // GIV-894: age-affirmation validation error — translations pending
  "auth.validation.ageAffirmationRequired",
  // Team page — translations pending
  "team.title",
  "team.subtitle",
  "team.comingSoon",
  "team.comingSoonDesc",
  // GIV-286: Charity wallet tier keys — translations pending
  "wallet.safe.detecting",
  "wallet.safe.signerCount",
  "wallet.safe.signerThreshold",
  // GIV-864 F4: GDPR erasure cron status indicators — translations pending
  "admin.dashboard.gdprCronTitle",
  "admin.dashboard.gdprCronScheduleDesc",
  "admin.dashboard.gdprCronLastRun",
  "admin.dashboard.gdprTotalErasures",
  "admin.dashboard.gdprPendingDue",
  "admin.dashboard.gdprZeroPending",
  "admin.dashboard.viewHealthReport",
  "admin.dashboard.gdprCronChecking",
  "admin.dashboard.cronActive",
  "admin.dashboard.cronFailed",
  "admin.dashboard.cronInactive",
  // GIV-1051: CFIA acceptance flow — pending final legal text & translation
  "cfia.signaturePad.ariaLabel",
  "cfia.signaturePad.placeholder",
  "cfia.signaturePad.clear",
  "cfia.signaturePad.clearButton",
  "cfia.modal.title",
  "cfia.modal.loading",
  "cfia.modal.reviewIntro",
  "cfia.modal.version",
  "cfia.modal.proceedToSign",
  "cfia.modal.scrollToEnd",
  "cfia.modal.signingIntro",
  "cfia.modal.signerLegend",
  "cfia.modal.signerName",
  "cfia.modal.signerNamePlaceholder",
  "cfia.modal.signerTitle",
  "cfia.modal.signerTitlePlaceholder",
  "cfia.modal.signerEmail",
  "cfia.modal.signerEmailPlaceholder",
  "cfia.modal.signatureLabel",
  "cfia.modal.back",
  "cfia.modal.submit",
  "cfia.modal.submitting",
  "cfia.modal.acceptedTitle",
  "cfia.modal.acceptedBody",
  "cfia.modal.close",
  "cfia.modal.errorTitle",
  "cfia.modal.errorDefault",
  "cfia.modal.retry",
  "cfia.legalText.title",
  "cfia.legalText.draftNotice",
  "cfia.legalText.placeholder1",
  "cfia.legalText.placeholder2",
  "cfia.legalText.placeholder3",
  "cfia.legalText.endMarker",
  "cfia.onboarding.acceptCfia",
  // Charity portal organization tab branding states — translations pending
  "organization.brandingUnavailable",
  "organization.brandingUnavailableHint",
  "organization.brandingClaimCta",
  "organization.claimUnderReview",
  "organization.claimUnderReviewHint",
  // OAuth claim page fields — translations pending
  "charity.claim.yourFullName",
  "charity.claim.secondContactNamePlaceholder",
  "charity.claim.secondContactEmailPlaceholder",
  "charity.claim.submitted",
]);

type ResourceMap = Record<string, { translation: Record<string, string> }>;

describe("Cross-language key parity", () => {
  const typedResources = resources as unknown as ResourceMap;
  const enKeys = Object.keys(typedResources.en.translation).sort();

  it("en.ts has translation keys", () => {
    expect(enKeys.length).toBeGreaterThan(0);
  });

  it("all 11 non-English languages exist in resources", () => {
    for (const lang of LANGUAGE_CODES) {
      expect(typedResources[lang]).toBeDefined();
      expect(typedResources[lang].translation).toBeDefined();
    }
  });

  it.each(LANGUAGE_CODES)(
    "%s contains all en.ts keys (excluding known untranslated)",
    (lang) => {
      const langKeys = new Set(Object.keys(typedResources[lang].translation));
      const unexpectedMissing = enKeys.filter(
        (key) => !langKeys.has(key) && !KNOWN_UNTRANSLATED_KEYS.has(key),
      );

      if (unexpectedMissing.length > 0) {
        // eslint-disable-next-line no-console -- diagnostic output for CI
        console.error(
          `${lang} is missing ${unexpectedMissing.length} key(s) not in the known-untranslated allowlist.\nAdd translations to ${lang}.ts, or add to KNOWN_UNTRANSLATED_KEYS if tracked by GIV-260:\n${unexpectedMissing.map((k) => `  "${k}"`).join("\n")}`,
        );
      }
      expect(unexpectedMissing).toHaveLength(0);
    },
  );

  it.each(LANGUAGE_CODES)(
    "%s has no orphaned keys absent from en.ts",
    (lang) => {
      const enKeySet = new Set(enKeys);
      const langKeys = Object.keys(typedResources[lang].translation);
      const orphaned = langKeys.filter((key) => !enKeySet.has(key));

      if (orphaned.length > 0) {
        // eslint-disable-next-line no-console -- diagnostic output for CI
        console.error(
          `${lang} has ${orphaned.length} orphaned key(s) not in en.ts — remove or add to en.ts:\n${orphaned.map((k) => `  "${k}"`).join("\n")}`,
        );
      }
      expect(orphaned).toHaveLength(0);
    },
  );

  it("known-untranslated allowlist has no stale entries", () => {
    const enKeySet = new Set(enKeys);
    const stale = [...KNOWN_UNTRANSLATED_KEYS].filter(
      (key) => !enKeySet.has(key),
    );

    if (stale.length > 0) {
      // eslint-disable-next-line no-console -- diagnostic output for CI
      console.error(
        `${stale.length} key(s) in KNOWN_UNTRANSLATED_KEYS no longer exist in en.ts — remove them:\n${stale.map((k) => `  "${k}"`).join("\n")}`,
      );
    }
    expect(stale).toHaveLength(0);
  });

  it("known-untranslated allowlist shrinks as translations are added", () => {
    const firstLangKeys = new Set(
      Object.keys(typedResources[LANGUAGE_CODES[0]].translation),
    );
    const nowTranslated = [...KNOWN_UNTRANSLATED_KEYS].filter((key) =>
      firstLangKeys.has(key),
    );

    if (nowTranslated.length > 0) {
      // eslint-disable-next-line no-console -- diagnostic output for CI
      console.error(
        `${nowTranslated.length} key(s) in KNOWN_UNTRANSLATED_KEYS are now translated — remove them from the allowlist:\n${nowTranslated.map((k) => `  "${k}"`).join("\n")}`,
      );
    }
    expect(nowTranslated).toHaveLength(0);
  });

  it("reports summary of translation coverage", () => {
    const summary: Array<{
      language: string;
      total: number;
      missing: number;
      coverage: string;
    }> = [];

    for (const lang of LANGUAGE_CODES) {
      const langKeys = new Set(Object.keys(typedResources[lang].translation));
      const missing = enKeys.filter((key) => !langKeys.has(key));
      summary.push({
        language: lang,
        total: langKeys.size,
        missing: missing.length,
        coverage: `${(((enKeys.length - missing.length) / enKeys.length) * 100).toFixed(1)}%`,
      });
    }

    // eslint-disable-next-line no-console -- diagnostic output for CI
    console.table(summary);
    expect(summary.length).toBe(LANGUAGE_CODES.length);
  });
});
