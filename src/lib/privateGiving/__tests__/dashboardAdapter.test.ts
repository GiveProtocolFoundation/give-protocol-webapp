import { describe, it, expect } from "@jest/globals";
import type { Transaction } from "@/types/contribution";
import {
  convertToCSVWithFields,
  formatTransactionsForEnhancedExport,
  getFieldsToInclude,
} from "@/utils/enhancedExport";
import {
  FILTER_GIVE_PROTOCOL_ALL,
  FILTER_GIVE_PROTOCOL_DONATIONS,
  mapPrivateRecordToTransaction,
  matchesContributionDateRange,
  matchesContributionTypeFilter,
  mergeDashboardContributions,
  PRIVATE_RECORD_PURPOSE,
} from "../dashboardAdapter";
import type { StoredGiftRecord } from "../recordSchema";

/**
 * Build a StoredGiftRecord test fixture
 * @param id - Record UUID
 * @param overrides - Gift payload overrides
 * @returns StoredGiftRecord fixture
 */
function makeStoredRecord(
  id: string,
  overrides: Partial<StoredGiftRecord["data"]> = {},
): StoredGiftRecord {
  return {
    id,
    created_at: "2026-06-15T10:00:00.000Z",
    updated_at: "2026-06-15T10:00:00.000Z",
    data: {
      schema_version: 1,
      ...overrides,
    },
  };
}

const GP_CRYPTO: Transaction = {
  id: "gp-crypto-1",
  hash: "0xabc123456789",
  chainId: 8453,
  amount: 250,
  cryptoType: "USDC",
  fiatValue: 250,
  timestamp: "2026-04-10T15:30:00.000Z",
  status: "completed",
  purpose: "Donation",
  metadata: {
    organization: "Ocean Cleanup Fund",
    category: "Donation",
  },
};

const GP_FIAT: Transaction = {
  id: "gp-fiat-1",
  amount: 100,
  cryptoType: "USD",
  fiatValue: 100,
  timestamp: "2026-09-01T14:00:00.000Z",
  status: "completed",
  purpose: "Fiat Donation",
  metadata: {
    organization: "Global Water Trust",
    category: "Fiat Donation",
    isFiatDonation: true,
    paymentMethod: "PayPal",
  },
};

const GP_VOLUNTEER: Transaction = {
  id: "gp-vol-1",
  amount: 0,
  timestamp: "2026-03-05T09:00:00.000Z",
  status: "completed",
  purpose: "Volunteer Hours",
  metadata: {
    organization: "City Food Bank",
    hours: 4,
    description: "Weekend pantry shift",
  },
};

describe("dashboardAdapter and unified CSV export", () => {
  it("merges Give Protocol contributions and private records chronologically in browser memory", () => {
    const privateDated = makeStoredRecord(
      "11111111-1111-4111-8111-111111111111",
      {
        charity_name: "Neighborhood Shelter",
        charity_country: "US",
        charity_tax_id: "123456789",
        amount_minor: 7550,
        deductible_amount_minor: 7550,
        currency: "USD",
        donated_at: "2026-07-20",
        vendor_platform: "Benevity",
      },
    );

    const merged = mergeDashboardContributions(
      [GP_CRYPTO, GP_FIAT, GP_VOLUNTEER],
      [privateDated],
    );

    expect(merged.map((entry) => entry.id)).toEqual([
      "gp-fiat-1",
      "private-11111111-1111-4111-8111-111111111111",
      "gp-crypto-1",
      "gp-vol-1",
    ]);
    expect(merged[1]).toMatchObject({
      purpose: PRIVATE_RECORD_PURPOSE,
      amount: 75.5,
      cryptoType: "USD",
      metadata: {
        organization: "Neighborhood Shelter",
        isPrivateRecord: true,
        source: "private_record",
        verificationStatus: "self_recorded",
        charityCountry: "US",
        charityTaxId: "12-3456789",
        vendorPlatform: "Benevity",
      },
    });
  });

  it("filters between all items, Give Protocol items, Give Protocol donations, and private records", () => {
    const privateTx = mapPrivateRecordToTransaction(
      makeStoredRecord("22222222-2222-4222-8222-222222222222", {
        charity_name: "Outside Charity",
        amount_minor: 5000,
        currency: "EUR",
        donated_at: "2026-05-01",
      }),
    );
    const items = [GP_CRYPTO, GP_FIAT, GP_VOLUNTEER, privateTx];

    expect(
      items.filter((item) => matchesContributionTypeFilter(item, "all")),
    ).toHaveLength(4);
    expect(
      items
        .filter((item) =>
          matchesContributionTypeFilter(item, FILTER_GIVE_PROTOCOL_ALL),
        )
        .map((item) => item.id),
    ).toEqual(["gp-crypto-1", "gp-fiat-1", "gp-vol-1"]);
    expect(
      items
        .filter((item) =>
          matchesContributionTypeFilter(item, FILTER_GIVE_PROTOCOL_DONATIONS),
        )
        .map((item) => item.id),
    ).toEqual(["gp-crypto-1", "gp-fiat-1"]);
    expect(
      items
        .filter((item) =>
          matchesContributionTypeFilter(item, PRIVATE_RECORD_PURPOSE),
        )
        .map((item) => item.id),
    ).toEqual(["private-22222222-2222-4222-8222-222222222222"]);
  });

  it("includes undated private records when no date filter is set and excludes them when filtering by date", () => {
    const undatedTx = mapPrivateRecordToTransaction(
      makeStoredRecord("33333333-3333-4333-8333-333333333333", {
        charity_name: "Scanned Receipt",
      }),
    );
    expect(matchesContributionDateRange(undatedTx, "", "")).toBe(true);
    expect(matchesContributionDateRange(undatedTx, "2026-01-01", "")).toBe(
      false,
    );
    expect(
      matchesContributionDateRange(GP_CRYPTO, "2026-01-01", "2026-12-31"),
    ).toBe(true);
    expect(
      matchesContributionDateRange(GP_CRYPTO, "2026-05-01", "2026-12-31"),
    ).toBe(false);
  });

  it("exports unified CSV with provenance columns, blank undated fields, and formula escaping", () => {
    const untrustedPrivate = mapPrivateRecordToTransaction(
      makeStoredRecord("44444444-4444-4444-8444-444444444444", {
        charity_name: '=HYPERLINK("https://evil.example")',
        notes: "+SUM(1,2)",
        charity_country: "CA",
        charity_tax_id: "119219814RR0001",
      }),
    );
    const mixed = [GP_FIAT, untrustedPrivate];
    const formatted = formatTransactionsForEnhancedExport(mixed);
    const fields = getFieldsToInclude(mixed);
    const csv = convertToCSVWithFields(
      formatted as unknown as Array<Record<string, unknown>>,
      fields,
    );

    expect(formatted[0]).toMatchObject({
      source: "give_protocol",
      verificationStatus: "attested",
      organization: "Global Water Trust",
    });
    expect(formatted[1]).toMatchObject({
      date: "",
      amount: "",
      fiatValue: "",
      source: "private_record",
      verificationStatus: "self_recorded",
      charityCountry: "CA",
      organization: '\'=HYPERLINK("https://evil.example")',
      description: "'+SUM(1,2)",
    });
    expect(csv.split("\n")[0]).toContain("source");
    expect(csv.split("\n")[0]).toContain("verificationStatus");
    expect(csv).toContain('"\'=HYPERLINK(""https://evil.example"")"');
  });

  it("keeps date-only private records timezone-stable across filtering and CSV export", () => {
    const datedPrivate = mapPrivateRecordToTransaction(
      makeStoredRecord("55555555-5555-4555-8555-555555555555", {
        charity_name: "Pacific Charity",
        donated_at: "2026-07-20",
        amount_minor: 5000,
        currency: "USD",
      }),
    );

    expect(datedPrivate.timestamp).toBe("2026-07-20");
    expect(
      matchesContributionDateRange(datedPrivate, "2026-07-20", "2026-07-20"),
    ).toBe(true);
    expect(
      matchesContributionDateRange(datedPrivate, "2026-07-21", "2026-07-21"),
    ).toBe(false);
    expect(formatTransactionsForEnhancedExport([datedPrivate])[0].date).toBe(
      "2026-07-20",
    );
  });

  it("keeps amount and fiatValue columns in CSV when exporting only a zero-valued private gift", () => {
    const zeroPrivate = mapPrivateRecordToTransaction(
      makeStoredRecord("66666666-6666-4666-8666-666666666666", {
        charity_name: "Zero Receipt",
        donated_at: "2026-08-01",
        amount_minor: 0,
        currency: "USD",
      }),
    );
    const fields = getFieldsToInclude([zeroPrivate]);
    const formatted = formatTransactionsForEnhancedExport([zeroPrivate]);
    const csv = convertToCSVWithFields(
      formatted as unknown as Array<Record<string, unknown>>,
      fields,
    );

    expect(fields.amount).toBe(true);
    expect(fields.fiatValue).toBe(true);
    expect(fields.cryptoType).toBe(true);
    expect(formatted[0].amount).toBe("0.00");
    expect(formatted[0].fiatValue).toBe("$0.00");
    expect(csv.split("\n")[0]).toContain("amount");
    expect(csv.split("\n")[0]).toContain("fiatValue");
  });
});
