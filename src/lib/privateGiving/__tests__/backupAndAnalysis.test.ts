import { describe, it, expect } from "@jest/globals";
import { buildBackupJson, buildCsv, parseBackupJson } from "../backup";
import {
  backupPromptReason,
  filterRecords,
  findPossibleDuplicates,
  matchesExisting,
  recordsSinceBackup,
  totalsByCurrency,
} from "../analysis";
import {
  formatTaxId,
  parseGiftRecord,
  parseMoneyInput,
  type StoredGiftRecord,
} from "../recordSchema";

/**
 * Build a stored gift record fixture
 * @param id - Record UUID
 * @param data - Record payload fields
 * @param created - ISO timestamp
 * @returns Stored gift record fixture
 */
function makeRecord(
  id: string,
  data: Record<string, unknown>,
  created = "2026-12-01T00:00:00.000Z",
): StoredGiftRecord {
  return {
    id,
    created_at: created,
    updated_at: created,
    data: { schema_version: 1, ...data },
  };
}

const ID_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ID_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("record schema", () => {
  it("accepts a record with only the version", () => {
    expect(parseGiftRecord({ schema_version: 1 })).toMatchObject({
      errors: [],
    });
  });

  it("normalizes US EINs, accepts non-US alphanumeric tax IDs, and keeps legacy compatibility", () => {
    const usOk = parseGiftRecord({
      schema_version: 1,
      charity_country: "us",
      charity_tax_id: "12-3456789",
      currency: "usd",
    });
    expect(usOk.errors).toEqual([]);
    expect(usOk.record).toMatchObject({
      charity_country: "US",
      charity_tax_id: "123456789",
      currency: "USD",
    });

    const caOk = parseGiftRecord({
      schema_version: 1,
      charity_country: "CA",
      charity_tax_id: "119219814 RR 0001",
    });
    expect(caOk.errors).toEqual([]);
    expect(caOk.record).toMatchObject({
      charity_country: "CA",
      charity_tax_id: "119219814 RR 0001",
    });
    expect(formatTaxId("119219814RR0001", "CA")).toBe("119219814RR0001");
    expect(formatTaxId("123456789", "US")).toBe("12-3456789");

    const gbOk = parseGiftRecord({
      schema_version: 1,
      charity_country: "GB",
      charity_tax_id: "SC039999",
    });
    expect(gbOk.errors).toEqual([]);

    const mxOk = parseGiftRecord({
      schema_version: 1,
      charity_country: "MX",
      charity_tax_id: "CRM-670210-9K6",
    });
    expect(mxOk.errors).toEqual([]);

    // Backward compatibility with legacy charity_ein and irs_list_result
    const legacy = parseGiftRecord({
      schema_version: 1,
      charity_ein: "12-3456789",
      irs_list_result: {
        on_list: true,
        list_date: "2026-12-01",
        listed_name: "HOPE KITCHEN",
        listed_ein: "123456789",
      },
    });
    expect(legacy.errors).toEqual([]);
    expect(legacy.record).toMatchObject({
      charity_tax_id: "12-3456789",
      registry_lookup_result: {
        registry_name: "IRS",
        country: "US",
        on_list: true,
        list_date: "2026-12-01",
        listed_name: "HOPE KITCHEN",
        listed_tax_id: "123456789",
      },
    });

    const badUs = parseGiftRecord({
      schema_version: 1,
      charity_country: "US",
      charity_tax_id: "123",
      donated_at: "2026-13-01",
      amount_minor: -5,
    });
    expect(badUs.errors.sort()).toEqual([
      "amount_minor",
      "charity_tax_id",
      "donated_at",
    ]);

    const badCountry = parseGiftRecord({
      schema_version: 1,
      charity_country: "USA",
    });
    expect(badCountry.errors).toContain("charity_country");

    expect(parseGiftRecord({ schema_version: 2 }).record).toBeNull();
  });

  it("parses typed amounts into minor units", () => {
    expect(parseMoneyInput("1,250.5")).toBe(125050);
    expect(parseMoneyInput("50")).toBe(5000);
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("")).toBeNull();
  });
});

describe("backup file", () => {
  const records = [
    makeRecord(ID_A, {
      charity_name: "Food Bank",
      amount_minor: 5000,
      currency: "USD",
      donated_at: "2026-02-01",
    }),
    makeRecord(ID_B, { notes: "incomplete" }),
  ];

  it("round-trips records with their ids", () => {
    const parsed = parseBackupJson(buildBackupJson(records));
    expect(parsed.invalid).toBe(0);
    expect(parsed.records.map((entry) => entry.id)).toEqual([ID_A, ID_B]);
    expect(parsed.records[0].data).toMatchObject({ ...records[0].data });
  });

  it("documents in the file itself that it is not encrypted", () => {
    const file = JSON.parse(buildBackupJson(records));
    expect(file.format).toBe("give-protocol-private-giving-backup");
    expect(file.backup_version).toBe(1);
    expect(file.notice).toMatch(/not encrypted/i);
  });

  it("skips invalid entries and repeated ids, and rejects other files", () => {
    const file = JSON.parse(buildBackupJson(records));
    file.records.push({ id: "not-a-uuid", data: { schema_version: 1 } });
    file.records.push({
      id: ID_C,
      data: { schema_version: 1, charity_country: "US", charity_tax_id: "12" },
    });
    file.records.push(file.records[0]);
    const parsed = parseBackupJson(JSON.stringify(file));
    expect(parsed.records).toHaveLength(2);
    expect(parsed.invalid).toBe(2);
    expect(() => parseBackupJson("{}")).toThrow(
      "private_giving:backup_invalid",
    );
    expect(() => parseBackupJson("not json")).toThrow(
      "private_giving:backup_invalid",
    );
  });

  it("writes a CSV that spreadsheets will not run as formulas", () => {
    const csv = buildCsv([
      makeRecord(ID_A, { charity_name: '=HYPERLINK("x")', notes: "a, b" }),
    ]);
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv).toContain('"a, b"');
    expect(csv.split("\r\n")[0]).toContain("charity_name");
  });
});

describe("analysis", () => {
  const gifts = [
    makeRecord(ID_A, {
      charity_country: "US",
      charity_tax_id: "123456789",
      donated_at: "2026-02-01",
      amount_minor: 5000,
      currency: "USD",
      deductible_amount_minor: 5000,
    }),
    makeRecord(ID_B, {
      charity_country: "US",
      charity_tax_id: "123456789",
      donated_at: "2026-02-01",
      amount_minor: 5000,
      currency: "USD",
    }),
    makeRecord(ID_C, {
      charity_name: "Shelter",
      donated_at: "2025-07-01",
      amount_minor: 2000,
      currency: "EUR",
    }),
    makeRecord("dddddddd-dddd-4ddd-8ddd-dddddddddddd", {
      notes: "no details yet",
    }),
  ];

  it("flags the same charity, date and amount as possible duplicates", () => {
    expect([...findPossibleDuplicates(gifts)].sort()).toEqual([ID_A, ID_B]);
    expect(matchesExisting(gifts[0].data, gifts, ID_A)).toBe(true);
    expect(matchesExisting(gifts[2].data, gifts, ID_C)).toBe(false);
  });

  it("totals by currency and counts records without amounts", () => {
    const { totals, missingAmount } = totalsByCurrency(gifts);
    expect(totals).toEqual([
      { currency: "USD", amountMinor: 10000, deductibleMinor: 5000, count: 2 },
      { currency: "EUR", amountMinor: 2000, deductibleMinor: 0, count: 1 },
    ]);
    expect(missingAmount).toBe(1);
  });

  it("filters by year and search text, undated last", () => {
    expect(filterRecords(gifts, "2025", "").map((entry) => entry.id)).toEqual([
      ID_C,
    ]);
    expect(
      filterRecords(gifts, "", "shelter").map((entry) => entry.id),
    ).toEqual([ID_C]);
    expect(filterRecords(gifts, "undated", "")).toHaveLength(1);
    expect(filterRecords(gifts, "", "").at(-1)?.data.notes).toBe(
      "no details yet",
    );
  });

  it("asks for a backup after the first records, when records changed, and each January", () => {
    expect(backupPromptReason(0, null, 0)).toBeNull();
    expect(backupPromptReason(2, null, 2)).toBe("first");
    expect(
      backupPromptReason(
        2,
        "2026-06-01T00:00:00Z",
        1,
        new Date("2026-07-01T00:00:00Z"),
      ),
    ).toBe("changed");
    expect(
      backupPromptReason(
        2,
        "2026-06-01T00:00:00Z",
        0,
        new Date("2027-01-10T12:00:00Z"),
      ),
    ).toBe("yearly");
    expect(
      backupPromptReason(
        2,
        "2027-01-02T00:00:00Z",
        0,
        new Date("2027-01-10T12:00:00Z"),
      ),
    ).toBeNull();
  });

  it("counts records added or changed after the last backup", () => {
    const list = [
      makeRecord(ID_A, {}, "2026-01-01T00:00:00.000Z"),
      makeRecord(ID_B, {}, "2026-03-01T00:00:00.000Z"),
    ];
    expect(recordsSinceBackup(list, null)).toBe(2);
    expect(recordsSinceBackup(list, "2026-02-01T00:00:00.000Z")).toBe(1);
  });
});
