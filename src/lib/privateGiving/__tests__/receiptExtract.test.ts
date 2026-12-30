import { describe, it, expect } from "@jest/globals";
import {
  amountsInLine,
  analyzeReceipt,
  datesInLine,
  findEins,
  findTaxIds,
  parseForwardedHeaders,
  suggestRecord,
} from "../receipt/receiptExtract";

const GIVEBUTTER = `---------- Forwarded message ---------
From: Hope Kitchen via Givebutter <receipts@givebutter.com>
Date: Mon, Dec 15, 2026 at 10:04 AM
Subject: Thank you for your donation!
To: donor@example.com

Thank you for your gift to Hope Kitchen!
Donation amount: $100.00
Givebutter tip: $5.00
Total charged: $105.00
Date: December 15, 2026
Hope Kitchen is a 501(c)(3) organization, EIN 12-3456789.
No goods or services were provided in exchange for this contribution.
Transaction ID: GB-88421`;

const APPLE_FORWARD = `Sent from my iPhone

Begin forwarded message:

From: "Springfield Food Bank" <giving@springfieldfoodbank.org>
Subject: Your monthly gift receipt
Date: November 3, 2026 at 8:00:00 AM EST
To: Donor <donor@example.com>

Thank you for your monthly gift of $25.00.
Tax-deductible amount: $25.00`;

const BENEVITY = `Benevity Causes
Donation receipt
American Online Giving Foundation
Recommended charity: City Animal Shelter
Amount: USD 250.00
Donation date: 2026-03-04`;

describe("receipt reading", () => {
  it("finds amounts with their currency", () => {
    expect(amountsInLine("Total: $1,250.50")).toEqual([
      { minor: 125050, currency: "USD" },
    ]);
    expect(amountsInLine("Gift €30")).toEqual([
      { minor: 3000, currency: "EUR" },
    ]);
    expect(amountsInLine("Amount 45.00 CAD")).toEqual([
      { minor: 4500, currency: "CAD" },
    ]);
    expect(amountsInLine("Phone 555-1234")).toEqual([]);
  });

  it("finds dates in common receipt formats", () => {
    expect(datesInLine("December 15, 2026")).toEqual(["2026-12-15"]);
    expect(datesInLine("Dec. 5th, 2026")).toEqual(["2026-12-05"]);
    expect(datesInLine("15 March 2026")).toEqual(["2026-03-15"]);
    expect(datesInLine("12/15/2026")).toEqual(["2026-12-15"]);
    expect(datesInLine("25/12/2026")).toEqual(["2026-12-25"]);
    expect(datesInLine("2026-02-30")).toEqual([]);
  });

  it("finds EINs with a dash or a label, and ignores other numbers", () => {
    expect(findEins("EIN 12-3456789")).toEqual(["123456789"]);
    expect(findEins("Tax ID: 987654321")).toEqual(["987654321"]);
    expect(findEins("Call 555-123-4567 or order 123456789")).toEqual([]);
  });

  it("reads the original sender and date under a Gmail forward", () => {
    expect(parseForwardedHeaders(GIVEBUTTER)).toEqual({
      from: "Hope Kitchen via Givebutter <receipts@givebutter.com>",
      date: "Mon, Dec 15, 2026 at 10:04 AM",
    });
  });

  it("reads the original sender and date under an Apple Mail forward", () => {
    const findings = analyzeReceipt(APPLE_FORWARD, {
      from: "Donor <donor@example.com>",
      date: "Tue, 04 Nov 2026 09:00:00 -0500",
    });
    expect(findings.originalSender).toBe(
      '"Springfield Food Bank" <giving@springfieldfoodbank.org>',
    );
    expect(findings.originalDate).toBe("2026-11-03");
  });

  it("finds international charity tax IDs and infers their country", () => {
    expect(findTaxIds("CRA BN: 119219814 RR 0001")).toEqual([
      { country: "CA", id: "119219814RR0001" },
    ]);
    expect(findTaxIds("RFC: CRM-670210-9K6")).toEqual([
      { country: "MX", id: "CRM6702109K6" },
    ]);
    expect(findTaxIds("Registered charity number: SC039999")).toEqual([
      { country: "GB", id: "SC039999" },
    ]);
    expect(findTaxIds("Oxfam is a Registered Charity No. 202918")).toEqual([
      { country: "GB", id: "202918" },
    ]);
  });

  it("pre-fills only what the receipt makes clear", () => {
    const { record, prefilled } = suggestRecord(analyzeReceipt(GIVEBUTTER));
    expect(record).toMatchObject({
      charity_country: "US",
      charity_tax_id: "123456789",
      amount_minor: 10000,
      currency: "USD",
      donated_at: "2026-12-15",
      external_receipt_ref: "GB-88421",
      goods_or_services_provided: false,
      vendor_platform: "Givebutter",
    });
    // A platform sent it, so the sender name is not taken as the charity
    expect(record.charity_name).toBeUndefined();
    expect(prefilled.has("charity_name")).toBe(false);
    expect(prefilled.has("amount_minor")).toBe(true);
  });

  it("leaves the amount blank when the receipt is ambiguous", () => {
    const text =
      "Gift to Food Bank: $50.00\nGift to Shelter: $75.00\nDate: 2026-01-10";
    const { record, prefilled } = suggestRecord(analyzeReceipt(text));
    expect(record.amount_minor).toBeUndefined();
    expect(prefilled.has("amount_minor")).toBe(false);
  });

  it("uses the sender name as the charity when no platform is involved, and flags recurring gifts", () => {
    const { record } = suggestRecord(analyzeReceipt(APPLE_FORWARD));
    expect(record.charity_name).toBe("Springfield Food Bank");
    expect(record.is_recurring).toBe(true);
    expect(record.amount_minor).toBe(2500);
    expect(record.deductible_amount_minor).toBe(2500);
  });

  it("names the donor-advised fund or giving platform that issued the receipt", () => {
    const findings = analyzeReceipt(BENEVITY);
    expect(findings.intermediary).toBe("American Online Giving Foundation");
    const { record } = suggestRecord(findings);
    expect(record.charity_name).toBe("American Online Giving Foundation");
    expect(record.amount_minor).toBe(25000);
    expect(record.donated_at).toBe("2026-03-04");
  });

  it("recognizes a Give Protocol receipt", () => {
    const findings = analyzeReceipt(
      "Thank you. Give Protocol Foundation\nhttps://giveprotocol.io",
      {
        from: "Give Protocol <notifications@giveprotocol.io>",
      },
    );
    expect(findings.isGiveProtocolReceipt).toBe(true);
  });

  it("skips generic sender display names instead of pre-filling them as the charity", () => {
    for (const from of [
      "mail <mail@example.org>",
      '"No-Reply" <noreply@example.org>',
      "Receipts <receipts@example.org>",
      "Info <info@example.org>",
      "email <email@example.org>",
    ]) {
      const { record, prefilled } = suggestRecord(
        analyzeReceipt("Direct Relief EIN 95-1831116\nDonation: $50.00", {
          from,
        }),
      );
      expect(record.charity_name).toBeUndefined();
      expect(prefilled.has("charity_name")).toBe(false);
    }
  });

  it("treats empty text, as from a scanned PDF, as unreadable and fills nothing", () => {
    const findings = analyzeReceipt("   ");
    expect(findings.readable).toBe(false);
    const { record, prefilled } = suggestRecord(findings);
    expect(prefilled.size).toBe(0);
    expect(record).toEqual({ schema_version: 1 });
  });
});
