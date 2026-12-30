import { describe, it, expect, afterEach, jest } from "@jest/globals";
import { ENV } from "@/config/env";
import { PrivateGivingError } from "../errors";
import {
  buildJevReceiptRequest,
  JEV_MODEL_VERSION,
  JEV_QUESTION_IDS,
} from "../receipt/jevQuestions";
import { applyJevAnswers, extractJevCandidates } from "../receipt/jevSuggest";
import { requestJevSuggestions } from "../receipt/jevClient";
import { redactReceiptText } from "../receipt/receiptRedact";

const SAMPLE_MULTI_AMOUNT_RECEIPT = `From: Hope Kitchen via Givebutter <[REDACTED_EMAIL]>
Date: Mon, Dec 15, 2026 at 10:04 AM
To: [REDACTED_NAME]

Dear [REDACTED_NAME],
Thank you for your gift to Hope Kitchen!
Donation amount: $100.00
Givebutter tip: $5.00
Total charged: $105.00
Date: December 15, 2026
Processed on: December 16, 2026
Hope Kitchen is a 501(c)(3) organization, EIN 12-3456789.
No goods or services were provided in exchange for this contribution.`;

describe("Jev 1.16.0 questions and suggestion mapper", () => {
  const originalFlag = ENV.ENABLE_PRIVATE_GIVING_JEV;

  afterEach(() => {
    Object.assign(ENV, { ENABLE_PRIVATE_GIVING_JEV: originalFlag });
  });

  it("pins model version jev-1.16.0 (never jev-latest) and includes companion Nouls for all Choice questions", () => {
    const candidates = extractJevCandidates(SAMPLE_MULTI_AMOUNT_RECEIPT);
    const request = buildJevReceiptRequest(
      SAMPLE_MULTI_AMOUNT_RECEIPT,
      candidates,
    );

    expect(JEV_MODEL_VERSION).toBe("jev-1.16.0");
    expect(request.model).toBe("jev-1.16.0");
    expect(request.model).not.toBe("jev-latest");
    expect(request.state).toEqual({
      receipt_text: SAMPLE_MULTI_AMOUNT_RECEIPT,
    });

    // Deductible amount Choice is paired with companion Noul states_deductible_amount
    expect(request.questions[JEV_QUESTION_IDS.statesDeductibleAmount]).toEqual(
      expect.objectContaining({ type: "noul" }),
    );
    expect(request.questions[JEV_QUESTION_IDS.deductibleAmount]).toEqual(
      expect.objectContaining({ type: "choice" }),
    );

    // Descriptive non-positional option keys for amounts, dates, and organizations
    const amountKeys = Object.keys(
      request.questions[JEV_QUESTION_IDS.giftAmount].criteria,
    );
    expect(amountKeys).toEqual(["usd_100_00", "usd_5_00", "usd_105_00"]);
  });

  it("leaves deductible_amount_minor blank when companion Noul states_deductible_amount is below threshold, even if deductible_amount Choice picks an option", () => {
    const candidates = extractJevCandidates(SAMPLE_MULTI_AMOUNT_RECEIPT);
    const hopeKitchenOption = candidates.organizations.find(
      (org) => org.name === "Hope Kitchen",
    );
    expect(hopeKitchenOption).toBeDefined();

    const { record, prefilled } = applyJevAnswers(
      {
        answers: {
          [JEV_QUESTION_IDS.hasGiftAmount]: { type: "noul", noul: 0.96 },
          [JEV_QUESTION_IDS.giftAmount]: {
            type: "choice",
            choice: "usd_100_00",
            probabilities: {
              usd_100_00: 0.91,
              usd_5_00: 0.02,
              usd_105_00: 0.07,
            },
          },
          // Receipt did NOT explicitly state a deductible amount figure
          [JEV_QUESTION_IDS.statesDeductibleAmount]: {
            type: "noul",
            noul: 0.18,
          },
          // Choice still returns a forced winner, which code MUST ignore
          [JEV_QUESTION_IDS.deductibleAmount]: {
            type: "choice",
            choice: "usd_100_00",
            probabilities: {
              usd_100_00: 0.88,
              usd_5_00: 0.04,
              usd_105_00: 0.08,
            },
          },
          [JEV_QUESTION_IDS.hasGiftDate]: { type: "noul", noul: 0.95 },
          [JEV_QUESTION_IDS.giftDate]: {
            type: "choice",
            choice: "date_2026_12_15",
            probabilities: {
              date_2026_12_15: 0.92,
              date_2026_12_16: 0.08,
            },
          },
          [JEV_QUESTION_IDS.isSingleCandidateCharity]: {
            type: "noul",
            noul: 0.94,
          },
          [JEV_QUESTION_IDS.hasCharityName]: { type: "noul", noul: 0.94 },
          [JEV_QUESTION_IDS.charityName]: {
            type: "choice",
            choice: hopeKitchenOption?.optionKey ?? "",
            probabilities: {
              [hopeKitchenOption?.optionKey ?? "org"]: 0.95,
            },
          },
          [JEV_QUESTION_IDS.statesNoGoodsOrServices]: {
            type: "noul",
            noul: 0.93,
          },
          [JEV_QUESTION_IDS.statesGoodsOrServicesProvided]: {
            type: "noul",
            noul: 0.04,
          },
          [JEV_QUESTION_IDS.statesRecurringGift]: {
            type: "noul",
            noul: 0.12,
          },
          [JEV_QUESTION_IDS.statesOneTimeGift]: {
            type: "noul",
            noul: 0.22,
          },
        },
      },
      candidates,
    );

    expect(record.charity_name).toBe("Hope Kitchen");
    expect(record.charity_tax_id).toBe("123456789");
    expect(record.charity_country).toBe("US");
    expect(record.amount_minor).toBe(10000);
    expect(record.currency).toBe("USD");
    expect(record.donated_at).toBe("2026-12-15");
    expect(record.goods_or_services_provided).toBe(false);
    // Companion Noul blocked false-positive deductible amount!
    expect(record.deductible_amount_minor).toBeNull();
    expect(prefilled.has("deductible_amount_minor")).toBe(false);
    // Both recurring and one-time Nouls were low, so recurring stays blank
    expect(record.is_recurring).toBeNull();
    expect(prefilled.has("is_recurring")).toBe(false);
  });

  it("populates deductible_amount_minor when companion Noul states_deductible_amount is >= 0.7", () => {
    const raw =
      "Doctors Without Borders USA (EIN 13-3433452)\nDonation Amount: $250.00 USD\nTax-Deductible Amount: $215.00 USD\nFair market value of tote bag: $35.00 USD\nDate: 2026-11-28";
    const { redactedText } = redactReceiptText(raw);
    const candidates = extractJevCandidates(redactedText);

    const { record, prefilled } = applyJevAnswers(
      {
        answers: {
          [JEV_QUESTION_IDS.hasGiftAmount]: { type: "noul", noul: 0.98 },
          [JEV_QUESTION_IDS.giftAmount]: {
            type: "choice",
            choice: "usd_250_00",
            probabilities: {
              usd_250_00: 0.94,
              usd_215_00: 0.04,
              usd_35_00: 0.02,
            },
          },
          [JEV_QUESTION_IDS.statesDeductibleAmount]: {
            type: "noul",
            noul: 0.97,
          },
          [JEV_QUESTION_IDS.deductibleAmount]: {
            type: "choice",
            choice: "usd_215_00",
            probabilities: {
              usd_250_00: 0.05,
              usd_215_00: 0.93,
              usd_35_00: 0.02,
            },
          },
          [JEV_QUESTION_IDS.statesGoodsOrServicesProvided]: {
            type: "noul",
            noul: 0.91,
          },
          [JEV_QUESTION_IDS.statesNoGoodsOrServices]: {
            type: "noul",
            noul: 0.05,
          },
        },
      },
      candidates,
    );

    expect(record.amount_minor).toBe(25000);
    expect(record.deductible_amount_minor).toBe(21500);
    expect(record.goods_or_services_provided).toBe(true);
    expect(prefilled.has("deductible_amount_minor")).toBe(true);
  });

  it("ignores unknown/injected Choice options not present in deterministic candidates", () => {
    const candidates = extractJevCandidates(SAMPLE_MULTI_AMOUNT_RECEIPT);
    const { record, prefilled } = applyJevAnswers(
      {
        answers: {
          [JEV_QUESTION_IDS.hasCharityName]: { type: "noul", noul: 0.99 },
          [JEV_QUESTION_IDS.charityName]: {
            type: "choice",
            choice: "injected_attacker_charity",
            probabilities: { injected_attacker_charity: 1 },
          },
          [JEV_QUESTION_IDS.hasGiftAmount]: { type: "noul", noul: 0.99 },
          [JEV_QUESTION_IDS.giftAmount]: {
            type: "choice",
            choice: "usd_999999_00",
            probabilities: { usd_999999_00: 1 },
          },
        },
      },
      candidates,
    );

    expect(record.charity_name).toBeNull();
    expect(record.amount_minor).toBeNull();
    expect(prefilled.has("charity_name")).toBe(false);
    expect(prefilled.has("amount_minor")).toBe(false);
  });

  it("refuses to call the relay when VITE_ENABLE_PRIVATE_GIVING_JEV is false and maps 429 to jev_rate_limited when enabled", async () => {
    Object.assign(ENV, { ENABLE_PRIVATE_GIVING_JEV: false });
    const mockFetch = jest.fn<typeof fetch>();

    await expect(
      requestJevSuggestions(SAMPLE_MULTI_AMOUNT_RECEIPT, {
        fetchImpl: mockFetch,
        accessToken: "jwt-token",
      }),
    ).rejects.toEqual(new PrivateGivingError("jev_unavailable"));
    expect(mockFetch).not.toHaveBeenCalled();

    Object.assign(ENV, {
      ENABLE_PRIVATE_GIVING_JEV: true,
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "sb_publishable_test",
    });
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: () => Promise.resolve({ error: "rate limited" }),
    } as unknown as Response);

    await expect(
      requestJevSuggestions(SAMPLE_MULTI_AMOUNT_RECEIPT, {
        fetchImpl: mockFetch,
        accessToken: "jwt-token",
      }),
    ).rejects.toEqual(new PrivateGivingError("jev_rate_limited"));
  });
});
