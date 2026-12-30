import { describe, it, expect } from "@jest/globals";
import { detectGmailVerification } from "../gmailVerification";
import {
  formatReceiptAddress,
  generateReceiptAlias,
} from "../emailInboxRepository";

describe("email inbox helpers", () => {
  it("generates lowercase alphanumeric aliases formatted on in.giveprotocol.net", () => {
    const alias = generateReceiptAlias();
    expect(alias).toMatch(/^[a-z0-9]{20}$/);
    expect(formatReceiptAddress(alias)).toBe(`${alias}@in.giveprotocol.net`);
  });

  it("detects Gmail auto-forwarding verification emails and extracts link and code", () => {
    const detected = detectGmailVerification({
      from: "Gmail Team <forwarding-noreply@google.com>",
      subject: "(#123456789) Gmail Forwarding Confirmation - Receive Mail",
      text: "Confirmation code: 123456789\nPlease click https://mail-settings.google.com/mail/vf-%5Babc%5D to confirm.",
    });
    expect(detected.isGmailVerification).toBe(true);
    expect(detected.code).toBe("123456789");
    expect(detected.link).toBe(
      "https://mail-settings.google.com/mail/vf-%5Babc%5D",
    );
  });

  it("leaves ordinary charity receipts untouched", () => {
    const ordinary = detectGmailVerification({
      from: "donations@redcross.org",
      subject: "Thank you for your gift",
      text: "Your donation of $50.00 was received.",
    });
    expect(ordinary).toEqual({
      isGmailVerification: false,
      code: null,
      link: null,
    });
  });
});
