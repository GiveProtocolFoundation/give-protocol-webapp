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
  "ppa.signaturePad.ariaLabel",
  // GIV-1076: OFAC screening admin-queue labels — translations pending
  "admin.charity.screenPassed",
  "admin.charity.screenFlagged",
  "admin.charity.screenUnavailable",
  "admin.charity.screenNotRun",
  "admin.charity.rescreen",
  "admin.charity.rescreenFailed",
  "ppa.signaturePad.placeholder",
  "ppa.signaturePad.clear",
  "ppa.signaturePad.clearButton",
  "ppa.modal.title",
  "ppa.modal.loading",
  "ppa.modal.reviewIntro",
  "ppa.modal.version",
  "ppa.modal.proceedToSign",
  "ppa.modal.scrollToEnd",
  "ppa.modal.signingIntro",
  "ppa.modal.signerLegend",
  "ppa.modal.signerName",
  "ppa.modal.signerNamePlaceholder",
  "ppa.modal.signerTitle",
  "ppa.modal.signerTitlePlaceholder",
  "ppa.modal.signerEmail",
  "ppa.modal.signerEmailPlaceholder",
  "ppa.modal.signatureLabel",
  "ppa.modal.back",
  "ppa.modal.submit",
  "ppa.modal.submitting",
  "ppa.modal.acceptedTitle",
  "ppa.modal.acceptedBody",
  "ppa.modal.close",
  "ppa.modal.errorTitle",
  "ppa.modal.errorDefault",
  "ppa.modal.retry",
  "ppa.legalText.title",
  "ppa.legalText.draftNotice",
  "ppa.legalText.placeholder1",
  "ppa.legalText.placeholder2",
  "ppa.legalText.placeholder3",
  "ppa.legalText.endMarker",
  "ppa.onboarding.acceptPpa",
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
  // GIV-1053/GIV-1054: fiat-forwarding admin + charity-facing strings — translations pending
  "admin.fiatForwarding.title",
  "admin.fiatForwarding.subtitle",
  "admin.fiatForwarding.refresh",
  "admin.fiatForwarding.newMonthlyRun",
  "admin.fiatForwarding.forwardingRuns",
  "admin.fiatForwarding.fiatFundLedger",
  "admin.fiatForwarding.ppaRulesTab",
  "admin.fiatForwarding.createRun",
  "admin.fiatForwarding.close",
  "admin.fiatForwarding.periodLabel",
  "admin.fiatForwarding.batchNotes",
  "admin.fiatForwarding.batchNotesPlaceholder",
  "admin.fiatForwarding.noCleared",
  "admin.fiatForwarding.charity",
  "admin.fiatForwarding.clearedUsd",
  "admin.fiatForwarding.holds",
  "admin.fiatForwarding.feesUsd",
  "admin.fiatForwarding.ppaStatus",
  "admin.fiatForwarding.feesFor",
  "admin.fiatForwarding.eligible",
  "admin.fiatForwarding.below",
  "admin.fiatForwarding.refreshPreview",
  "admin.fiatForwarding.creatingRun",
  "admin.fiatForwarding.createRunButton",
  "admin.fiatForwarding.monthlyRuns",
  "admin.fiatForwarding.noRuns",
  "admin.fiatForwarding.periodColumn",
  "admin.fiatForwarding.status",
  "admin.fiatForwarding.grants",
  "admin.fiatForwarding.netTotal",
  "admin.fiatForwarding.progress",
  "admin.fiatForwarding.action",
  "admin.fiatForwarding.progressSummary",
  "admin.fiatForwarding.inspect",
  "admin.fiatForwarding.transferMethod",
  "admin.fiatForwarding.methodAch",
  "admin.fiatForwarding.methodWire",
  "admin.fiatForwarding.bankTraceReference",
  "admin.fiatForwarding.referencePlaceholder",
  "admin.fiatForwarding.failureReasonLabel",
  "admin.fiatForwarding.auditNoteLabel",
  "admin.fiatForwarding.failureReasonPlaceholder",
  "admin.fiatForwarding.auditNotePlaceholder",
  "admin.fiatForwarding.saving",
  "admin.fiatForwarding.markAs",
  "admin.fiatForwarding.transitionGrantTo",
  "admin.fiatForwarding.netGrant",
  "admin.fiatForwarding.terminal",
  "admin.fiatForwarding.approve",
  "admin.fiatForwarding.markSent",
  "admin.fiatForwarding.settle",
  "admin.fiatForwarding.fail",
  "admin.fiatForwarding.run",
  "admin.fiatForwarding.ppaSnapshot",
  "admin.fiatForwarding.donationFund",
  "admin.fiatForwarding.cleared",
  "admin.fiatForwarding.fees",
  "admin.fiatForwarding.netGrantColumn",
  "admin.fiatForwarding.methodRef",
  "admin.fiatForwarding.actions",
  "admin.fiatForwarding.auditLog",
  "admin.fiatForwarding.noAuditEntries",
  "admin.fiatForwarding.timestamp",
  "admin.fiatForwarding.transition",
  "admin.fiatForwarding.note",
  "admin.fiatForwarding.created",
  "admin.fiatForwarding.fundBalances",
  "admin.fiatForwarding.fundBalancesDesc",
  "admin.fiatForwarding.noFunds",
  "admin.fiatForwarding.fundPpa",
  "admin.fiatForwarding.available",
  "admin.fiatForwarding.pending14d",
  "admin.fiatForwarding.heldDisputes",
  "admin.fiatForwarding.granted",
  "admin.fiatForwarding.ledgerEntries",
  "admin.fiatForwarding.noLedgerEntries",
  "admin.fiatForwarding.occurred",
  "admin.fiatForwarding.type",
  "admin.fiatForwarding.amount",
  "admin.fiatForwarding.reference",
  "admin.fiatForwarding.ppaRules",
  "admin.fiatForwarding.ppaRulesDesc",
  "admin.fiatForwarding.minNetGrant",
  "admin.fiatForwarding.minClearingPeriod",
  "admin.fiatForwarding.typicalMin",
  "admin.fiatForwarding.typicalMax",
  "admin.fiatForwarding.currencyPolicy",
  "admin.fiatForwarding.currencyPolicyDesc",
  "admin.fiatForwarding.saveRules",
  "charity.fiatDisbursements.title",
  "charity.fiatDisbursements.ppaNote",
  "charity.fiatDisbursements.loading",
  "charity.fiatDisbursements.empty",
  "charity.fiatDisbursements.reference",
  "charity.fiatDisbursements.period",
  "charity.fiatDisbursements.cleared",
  "charity.fiatDisbursements.fees",
  "charity.fiatDisbursements.netGrant",
  "charity.fiatDisbursements.status",
  "charity.fiatDisbursements.methodReference",
  "charity.fiatDisbursements.updated",
  // MVP-OPS-04: reconciliation (admin) — translations pending
  "admin.reconciliation.giftMissing",
  "admin.reconciliation.giftAmount",
  "admin.reconciliation.paymentMissing",
  "admin.reconciliation.refundMissing",
  "admin.reconciliation.refundAmount",
  "admin.reconciliation.refundNotAtProcessor",
  "admin.reconciliation.unknownTransaction",
  "admin.reconciliation.depositMissing",
  "admin.reconciliation.depositAmount",
  "admin.reconciliation.depositUnknown",
  "admin.reconciliation.grantGifts",
  "admin.reconciliation.grantNet",
  "admin.reconciliation.grantLedger",
  "admin.reconciliation.ledgerGrantUnknown",
  "admin.reconciliation.ledgerGift",
  "admin.reconciliation.covered",
  "admin.reconciliation.syncFailed",
  "admin.reconciliation.noDifferences",
  "admin.reconciliation.date",
  "admin.reconciliation.difference",
  "admin.reconciliation.expected",
  "admin.reconciliation.found",
  "admin.reconciliation.notEntered",
  "admin.reconciliation.enter",
  "admin.reconciliation.void",
  "admin.reconciliation.noBatches",
  "admin.reconciliation.batch",
  "admin.reconciliation.count",
  "admin.reconciliation.sales",
  "admin.reconciliation.helcimFees",
  "admin.reconciliation.net",
  "admin.reconciliation.deposit",
  "admin.reconciliation.noCharities",
  "admin.reconciliation.received",
  "admin.reconciliation.refunded",
  "admin.reconciliation.disputed",
  "admin.reconciliation.fees",
  "admin.reconciliation.formTitle",
  "admin.reconciliation.formHelp",
  "admin.reconciliation.depositedOn",
  "admin.reconciliation.bankReference",
  "admin.reconciliation.salesInput",
  "admin.reconciliation.feesInput",
  "admin.reconciliation.netCheck",
  "admin.reconciliation.save",
  "admin.reconciliation.month",
  "admin.reconciliation.totals",
  "admin.reconciliation.batchMonth",
  "admin.reconciliation.batchesTitle",
  "admin.reconciliation.charitiesTitle",
  "admin.reconciliation.tab",
  // PPA 9.6: recovery invoices (admin and charity) — translations pending
  "admin.recoveries.covered",
  "admin.recoveries.late",
  "admin.recoveries.notCovered",
  "admin.recoveries.issue",
  "admin.recoveries.paid",
  "admin.recoveries.void",
  "admin.recoveries.overdue",
  "admin.recoveries.open",
  "admin.recoveries.notEmailed",
  "admin.recoveries.markPaid",
  "admin.recoveries.email",
  "admin.recoveries.voidAction",
  "admin.recoveries.issueSummary",
  "admin.recoveries.paidSummary",
  "admin.recoveries.voidSummary",
  "admin.recoveries.paymentReference",
  "admin.recoveries.voidReason",
  "admin.recoveries.confirm",
  "admin.recoveries.none",
  "admin.recoveries.owed",
  "admin.recoveries.recoverBy",
  "admin.recoveries.outlook",
  "admin.recoveries.noInvoices",
  "admin.recoveries.number",
  "admin.recoveries.due",
  "admin.recoveries.emailed",
  "admin.recoveries.emailSent",
  "admin.recoveries.emailFailed",
  "admin.recoveries.loading",
  "admin.recoveries.owedTitle",
  "admin.recoveries.owedDesc",
  "admin.recoveries.invoicesTitle",
  "charity.recoveryInvoices.refund",
  "charity.recoveryInvoices.dispute",
  "charity.recoveryInvoices.disputeFee",
  "charity.recoveryInvoices.due",
  "charity.recoveryInvoices.paid",
  "charity.recoveryInvoices.void",
  "charity.recoveryInvoices.howToPay",
  "charity.recoveryInvoices.title",
  "charity.recoveryInvoices.desc",
  "admin.recoveries.tab",
  "charity.fiatDisbursements.recovered",
  // GIV-1057: Admin platform fee single-source-of-truth page — translations pending
  "admin.nav.feeSettings",
  "admin.fees.title",
  "admin.fees.readOnlyBadge",
  "admin.fees.subtitle",
  "admin.fees.refresh",
  "admin.fees.refreshing",
  "admin.fees.recordedRateLabel",
  "admin.fees.bpsFormat",
  "admin.fees.configSourceNote",
  "admin.fees.decisionLabel",
  "admin.fees.decidedAt",
  "admin.fees.contractCapLabel",
  "admin.fees.contractCapNote",
  "admin.fees.mismatchBannerTitle",
  "admin.fees.mismatchBannerBody",
  "admin.fees.rpcErrorBannerTitle",
  "admin.fees.rpcErrorBannerBody",
  "admin.fees.chainsHeading",
  "admin.fees.lastChecked",
  "admin.fees.col.chain",
  "admin.fees.col.contract",
  "admin.fees.col.effectiveFee",
  "admin.fees.col.source",
  "admin.fees.col.recordedRate",
  "admin.fees.col.status",
  "admin.fees.chainId",
  "admin.fees.unavailable",
  "admin.fees.source.onChain",
  "admin.fees.source.config",
  "admin.fees.blockNumber",
  "admin.fees.status.match",
  "admin.fees.status.mismatch",
  "admin.fees.status.error",
  "admin.fees.historyHeading",
  "admin.fees.onChainEventsHeading",
  "admin.fees.eventTransition",
  "admin.fees.eventsUnavailableNote",
  "admin.fees.noOnChainEvents",
  "admin.fees.opsRecordsHeading",
  "admin.fees.opsRecordsSubtitle",
  "admin.fees.opsCol.op",
  "admin.fees.opsCol.eta",
  "admin.fees.opsCol.executedTx",
  "admin.fees.opsCol.feeImpact",
  "admin.fees.opsPending",
  "admin.fees.opsFeeChanged",
  "admin.fees.opsFeeUnchanged",
  "admin.fees.timelockHeading",
  "admin.fees.timelockIntro",
  "admin.fees.timelock.whoTitle",
  "admin.fees.timelock.whoBody",
  "admin.fees.timelock.delayTitle",
  "admin.fees.timelock.delayBody",
  "admin.fees.timelock.verifyTitle",
  "admin.fees.timelock.verifyBody",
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
