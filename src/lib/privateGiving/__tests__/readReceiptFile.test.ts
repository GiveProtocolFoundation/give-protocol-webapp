/**
 * @jest-environment node
 */
import { describe, it, expect, jest } from "@jest/globals";
import { decodeHeaderValue, parseEmail } from "../receipt/emlParser";
import { readReceiptFile, MAX_RECEIPT_BYTES } from "../receipt/readReceiptFile";

const html = Buffer.from(
  "<html><head><style>p{}</style></head><body><p>Thank you for your gift</p><table><tr><td>Amount</td><td>$40.00</td></tr></table><p>Date: 2026-05-01</p><script>alert(1)</script></body></html>",
).toString("base64");
const pdfBytes = Buffer.from("%PDF-1.4 fake").toString("base64");

const EML = [
  "From: =?UTF-8?B?Q2FzYSBkZSBBY29naWRh?= <info@casa.org>",
  "Date: Fri, 01 May 2026 09:30:00 -0400",
  "Subject: =?UTF-8?Q?Gracias_por_tu_donaci=C3=B3n?=",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="outer"',
  "",
  "--outer",
  'Content-Type: multipart/alternative; boundary="inner"',
  "",
  "--inner",
  "Content-Type: text/html; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  html,
  "--inner--",
  "--outer",
  "Content-Type: application/pdf; name=receipt.pdf",
  "Content-Disposition: attachment; filename=receipt.pdf",
  "Content-Transfer-Encoding: base64",
  "",
  pdfBytes,
  "--outer--",
  "",
].join("\r\n");

describe("email reading", () => {
  it("decodes encoded headers", () => {
    expect(decodeHeaderValue("=?UTF-8?Q?Gracias_por_tu_donaci=C3=B3n?=")).toBe(
      "Gracias por tu donación",
    );
  });

  it("reads headers, HTML text and PDF attachments of a multipart email", () => {
    const email = parseEmail(new TextEncoder().encode(EML));
    expect(email.from).toBe("Casa de Acogida <info@casa.org>");
    expect(email.subject).toBe("Gracias por tu donación");
    expect(email.html).toContain("Thank you for your gift");
    expect(email.pdfs).toHaveLength(1);
  });

  it("reads quoted-printable text", () => {
    const eml =
      "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nDonaci=C3=B3n: $10.00 =\r\ntotal\r\n";
    expect(parseEmail(new TextEncoder().encode(eml)).text).toContain(
      "Donación: $10.00 total",
    );
  });
});

describe("opening receipt files", () => {
  it("reads an email, skipping scripts and styles, and its PDF attachment", async () => {
    const readPdf = jest.fn(() =>
      Promise.resolve("Official receipt EIN 12-3456789"),
    );
    const file = new File([EML], "receipt.eml", { type: "message/rfc822" });
    const read = await readReceiptFile(file, readPdf);
    expect(read.kind).toBe("email");
    expect(read.text).toContain("Thank you for your gift");
    expect(read.text).not.toContain("alert(1)");
    expect(read.text).toContain("EIN 12-3456789");
    expect(read.findings.eins).toEqual(["123456789"]);
    expect(read.findings.originalDate).toBe("2026-05-01");
    expect(readPdf).toHaveBeenCalledTimes(1);
  });

  it("opens a scanned PDF with no text as an unreadable receipt with blank fields", async () => {
    const file = new File([new Uint8Array([37, 80, 68, 70])], "scan.pdf", {
      type: "application/pdf",
    });
    const read = await readReceiptFile(file, () => Promise.resolve(""));
    expect(read.kind).toBe("pdf");
    expect(read.findings.readable).toBe(false);
    expect(read.findings.amounts).toEqual([]);
  });

  it("treats a PDF the reader cannot parse like a scanned one", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "broken.pdf", {
      type: "application/pdf",
    });
    const read = await readReceiptFile(file, () =>
      Promise.reject(new Error("bad pdf")),
    );
    expect(read.findings.readable).toBe(false);
  });

  it("does not read photos, which stay on the device", async () => {
    const readPdf = jest.fn(() => Promise.resolve(""));
    const file = new File([new Uint8Array([0xff, 0xd8])], "photo.jpg", {
      type: "image/jpeg",
    });
    const read = await readReceiptFile(file, readPdf);
    expect(read.kind).toBe("image");
    expect(read.findings.readable).toBe(false);
    expect(readPdf).not.toHaveBeenCalled();
  });

  it("refuses files over 10 MB and unknown types with code-only errors", async () => {
    const big = new File([new Uint8Array(MAX_RECEIPT_BYTES + 1)], "big.pdf", {
      type: "application/pdf",
    });
    await expect(readReceiptFile(big)).rejects.toMatchObject({
      code: "file_too_large",
      message: "private_giving:file_too_large",
    });
    const odd = new File(["x"], "secret-name.xyz", {
      type: "application/octet-stream",
    });
    const error = await readReceiptFile(odd).catch((e: Error) => e);
    expect(error).toMatchObject({ code: "file_unreadable" });
    expect((error as Error).message).not.toContain("secret-name");
  });
});
