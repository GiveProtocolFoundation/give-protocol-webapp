import { describe, it, expect } from "@jest/globals";
import { redactReceiptText } from "../receipt/receiptRedact";

const GIVEBUTTER_FORWARDED = `Sent from Maya's iPhone

---------- Forwarded message ---------
From: Maya Lin <maya.lin@personalmail.com>
Date: Mon, Dec 15, 2026 at 10:12 AM
Subject: Fwd: Thank you for your donation!
To: abcd1234efgh5678ijkl@in.giveprotocol.net

---------- Forwarded message ---------
From: Hope Kitchen via Givebutter <receipts@givebutter.com>
Date: Mon, Dec 15, 2026 at 10:04 AM
Subject: Thank you for your donation!
To: Maya Lin <maya.lin@personalmail.com>

Dear Maya Lin,

Thank you for your gift to Hope Kitchen!
Donor Name: Maya Lin
Donor Email: maya.lin@personalmail.com
Phone: (415) 555-0194
Billing Address: 742 Evergreen Terrace, Apt 4B, Springfield, IL 62704
Payment Method: Visa ending in 4242 (Exp: 09/29)
Donation amount: $100.00
Givebutter tip: $5.00
Total charged: $105.00
Date: December 15, 2026
Hope Kitchen is a 501(c)(3) organization, EIN 12-3456789.
No goods or services were provided in exchange for this contribution.
Transaction ID: GB-88421
Receipt Number: RCPT-2026-99102
View receipt online: https://givebutter.com/receipts/GB-88421?token=secret991&u=maya`;

const CLASSY_RECEIPT = `Official Tax Receipt
Doctors Without Borders USA
Federal Tax ID: 13-3433452

Billed To:
Jordan Alvarez
1600 Pennsylvania Ave NW
Washington, DC 20500

Thank you, Jordan Alvarez, for your generous support!
Order #: CL-77482910
Payment: Mastercard •••• 8821
Phone: +1 202-555-0148
Email: jordan.alvarez@example.org
Donation Amount: $250.00 USD
Tax-Deductible Amount: $215.00 USD
Fair market value of tote bag received: $35.00 USD
Donation Date: November 28, 2026`;

const DONORBOX_STRIPE_RECEIPT = `Hi Priya Nair!

Thanks for your monthly recurring donation to Rainforest Action Fund.
Organization Name: Rainforest Action Fund
EIN: 94-3328190

Receipt # DBX-440192
Stripe Charge: ch_3Q9xLm2eZvKYlo2C0abc9912
Donor ID: DNR-008812
Name: Priya Nair
Address: 88 Colin P Kelly Jr St
City: San Francisco
Zip Code: 94107
Paid with American Express ****1005
Amount: $45.00
Frequency: Monthly
Date: 2026-10-05
No goods or services were received in return for this gift.`;

const BENEVITY_WORKPLACE_RECEIPT = `Benevity Causes Portal — Tax Receipt
American Online Giving Foundation (EIN 81-0739440)
Recommended charity: City Animal Shelter

Employee Name: Carlos Mendoza
Employee ID: EMP-774120
Employer: Acme Corp
Email: cmendoza@acmecorp.example.com
Transaction Reference: BNV-2026-3391847
UUID: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d

Donation Date: 2026-03-04
Total Gift Amount: USD 500.00
No goods, services, or benefits were provided in exchange for this contribution.`;

const CRA_CANADIAN_RECEIPT = `OFFICIAL DONATION RECEIPT FOR INCOME TAX PURPOSES
Canadian Red Cross Society
Charity BN/Registration no.: 119219814 RR 0001

Official Donation Receipt No. 2026-CA-55821
Serial #: SER-991042
Donor:
Avery Tremblay
240 Sparks Street, Suite 300
Ottawa, ON K1P 6C9
Tel: 613.555.0177

Date gift received: 15 March 2026
Total amount received: $150.00 CAD
Eligible amount of gift for tax purposes: $150.00 CAD`;

const JUSTGIVING_UK_RECEIPT = `Thank you for supporting Oxfam GB!
Oxfam is a Registered Charity No. 202918 (Scotland SC039999).

Supporter: Oliver Wright
Address: 14 High Street
Oxford OX4 2JY
Mobile: +44 7700 900123
Alternative Tel: 01865 550199
Payment reference: JG-99481722
Paid by Debit Card xxxx-3319

Gift amount: £60.00
Date: 22/09/2026
No goods or services were provided in exchange for this donation.`;

describe("redactReceiptText", () => {
  it("strips donor PII on a forwarded Givebutter receipt while preserving charity, EIN, amounts, and date", () => {
    const result = redactReceiptText(GIVEBUTTER_FORWARDED);
    const text = result.redactedText;

    for (const secret of [
      "Maya Lin",
      "Maya's",
      "maya.lin@personalmail.com",
      "abcd1234efgh5678ijkl@in.giveprotocol.net",
      "555-0194",
      "742 Evergreen Terrace",
      "Apt 4B",
      "62704",
      "4242",
      "09/29",
      "GB-88421",
      "RCPT-2026-99102",
      "secret991",
    ]) {
      expect(text).not.toContain(secret);
    }

    // Preserves non-personal gift facts needed for form pre-filling
    expect(text).toContain("Hope Kitchen");
    expect(text).toContain("Givebutter");
    expect(text).toContain("EIN 12-3456789");
    expect(text).toContain("Donation amount: $100.00");
    expect(text).toContain("Givebutter tip: $5.00");
    expect(text).toContain("Total charged: $105.00");
    expect(text).toContain("December 15, 2026");
    expect(text).toContain("No goods or services were provided");
    expect(result.totalRedactions).toBeGreaterThanOrEqual(10);
  });

  it("strips multi-line Billed To blocks, greetings, card last-4, phone, and order ID on Classy receipts", () => {
    const { redactedText } = redactReceiptText(CLASSY_RECEIPT);

    for (const secret of [
      "Jordan Alvarez",
      "1600 Pennsylvania Ave",
      "20500",
      "CL-77482910",
      "8821",
      "202-555-0148",
      "jordan.alvarez@example.org",
    ]) {
      expect(redactedText).not.toContain(secret);
    }

    expect(redactedText).toContain("Doctors Without Borders USA");
    expect(redactedText).toContain("13-3433452");
    expect(redactedText).toContain("$250.00 USD");
    expect(redactedText).toContain("Tax-Deductible Amount: $215.00 USD");
    expect(redactedText).toContain("November 28, 2026");
  });

  it("strips Stripe IDs, Donorbox receipt/donor numbers, Name:, and Amex digits without touching Organization Name:", () => {
    const { redactedText } = redactReceiptText(DONORBOX_STRIPE_RECEIPT);

    for (const secret of [
      "Priya Nair",
      "DBX-440192",
      "ch_3Q9xLm2eZvKYlo2C0abc9912",
      "DNR-008812",
      "88 Colin P Kelly Jr St",
      "San Francisco",
      "94107",
      "1005",
    ]) {
      expect(redactedText).not.toContain(secret);
    }

    expect(redactedText).toContain("Organization Name: Rainforest Action Fund");
    expect(redactedText).toContain("94-3328190");
    expect(redactedText).toContain("$45.00");
    expect(redactedText).toContain("Monthly");
    expect(redactedText).toContain("2026-10-05");
  });

  it("strips employee/employer identifiers and UUIDs on Benevity workplace receipts", () => {
    const { redactedText } = redactReceiptText(BENEVITY_WORKPLACE_RECEIPT);

    for (const secret of [
      "Carlos Mendoza",
      "EMP-774120",
      "Acme Corp",
      "cmendoza@acmecorp.example.com",
      "BNV-2026-3391847",
      "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
    ]) {
      expect(redactedText).not.toContain(secret);
    }

    expect(redactedText).toContain("American Online Giving Foundation");
    expect(redactedText).toContain("EIN 81-0739440");
    expect(redactedText).toContain("City Animal Shelter");
    expect(redactedText).toContain("USD 500.00");
    expect(redactedText).toContain("2026-03-04");
  });

  it("strips Canadian postal codes, donor block, and serial numbers while preserving CRA RR charity numbers", () => {
    const { redactedText } = redactReceiptText(CRA_CANADIAN_RECEIPT);

    for (const secret of [
      "Avery Tremblay",
      "240 Sparks Street",
      "K1P 6C9",
      "613.555.0177",
      "2026-CA-55821",
      "SER-991042",
    ]) {
      expect(redactedText).not.toContain(secret);
    }

    expect(redactedText).toContain("Canadian Red Cross Society");
    expect(redactedText).toContain("119219814 RR 0001");
    expect(redactedText).toContain("15 March 2026");
    expect(redactedText).toContain("$150.00 CAD");
    expect(redactedText).toContain(
      "Eligible amount of gift for tax purposes: $150.00 CAD",
    );
  });

  it("strips UK postcodes, domestic/international UK phones, and supporter info while preserving UK charity numbers", () => {
    const { redactedText } = redactReceiptText(JUSTGIVING_UK_RECEIPT);

    for (const secret of [
      "Oliver Wright",
      "14 High Street",
      "OX4 2JY",
      "7700 900123",
      "01865 550199",
      "JG-99481722",
      "3319",
    ]) {
      expect(redactedText).not.toContain(secret);
    }

    expect(redactedText).toContain("Oxfam GB");
    expect(redactedText).toContain("Registered Charity No. 202918");
    expect(redactedText).toContain("SC039999");
    expect(redactedText).toContain("£60.00");
    expect(redactedText).toContain("22/09/2026");
  });

  it("uses optional in-browser donor hints without clobbering a charity that shares a first-name word", () => {
    const receipt =
      "Receipt issued for Hope Smith\nUnlabelled note: Hope Smith contributed $80.00 to Hope Kitchen on 2026-08-01.";
    const { redactedText } = redactReceiptText(receipt, {
      name: "Hope Smith",
      email: "hope.smith@example.com",
    });

    expect(redactedText).not.toContain("Hope Smith");
    expect(redactedText).toContain("Hope Kitchen");
    expect(redactedText).toContain("$80.00");
  });
});
