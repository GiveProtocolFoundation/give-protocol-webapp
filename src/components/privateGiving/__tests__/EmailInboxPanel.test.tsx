import { webcrypto } from "node:crypto";
import { TextEncoder, TextDecoder } from "node:util";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useAuth } from "@/contexts/AuthContext";
import { resetMockState, setMockResult, supabase } from "@/lib/supabase";
import { EmailInboxPanel } from "../EmailInboxPanel";
import type { ReadReceipt } from "@/lib/privateGiving/receipt/readReceiptFile";
import type { ReceiptInboxRow } from "@/lib/privateGiving/emailInboxRepository";

const mockUseAuth = jest.mocked(useAuth);

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}
if (typeof globalThis.TextEncoder === "undefined") {
  Object.defineProperty(globalThis, "TextEncoder", {
    value: TextEncoder,
    configurable: true,
  });
}
if (typeof globalThis.TextDecoder === "undefined") {
  Object.defineProperty(globalThis, "TextDecoder", {
    value: TextDecoder,
    configurable: true,
  });
}
if (typeof File.prototype.arrayBuffer !== "function") {
  File.prototype.arrayBuffer = function arrayBufferPolyfill() {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_1: ReceiptInboxRow = {
  id: "aaaaaaaa-1111-4111-8111-111111111111",
  user_id: USER_ID,
  storage_path: `${USER_ID}/aaaaaaaa-1111-4111-8111-111111111111.bin`,
  size_bytes: 2048,
  received_at: "2027-01-10T12:00:00Z",
  expires_at: "2027-04-10T12:00:00Z",
};

describe("EmailInboxPanel", () => {
  beforeEach(() => {
    resetMockState();
    jest.clearAllMocks();
    mockUseAuth.mockReturnValue({
      ...mockUseAuth(),
      user: { id: USER_ID },
    } as unknown as ReturnType<typeof useAuth>);
  });

  it("creates a private forwarding address when none exists and supports rotation", async () => {
    setMockResult("donor_receipt_aliases", { data: null, error: null });
    setMockResult("receipt_inbox", { data: [], error: null });

    render(
      <EmailInboxPanel
        decryptInboxEmail={jest.fn()}
        onOpenReceipt={jest.fn()}
        refreshToken={0}
      />,
    );

    const enableBtn = await screen.findByRole("button", {
      name: /create private forwarding address/i,
    });

    setMockResult("donor_receipt_aliases", {
      data: {
        user_id: USER_ID,
        alias: "abcd1234efgh5678ijkl",
        enabled: true,
        daily_limit: 25,
        created_at: "2027-01-10T12:00:00Z",
        updated_at: "2027-01-10T12:00:00Z",
      },
      error: null,
    });

    fireEvent.click(enableBtn);

    expect(
      await screen.findByText("abcd1234efgh5678ijkl@in.giveprotocol.net"),
    ).toBeInTheDocument();

    setMockResult("donor_receipt_aliases", {
      data: {
        user_id: USER_ID,
        alias: "mnop9012qrst3456uvwx",
        enabled: true,
        daily_limit: 25,
        created_at: "2027-01-10T12:00:00Z",
        updated_at: "2027-01-10T12:05:00Z",
      },
      error: null,
    });

    fireEvent.click(screen.getByRole("button", { name: /rotate address/i }));
    expect(
      await screen.findByText("mnop9012qrst3456uvwx@in.giveprotocol.net"),
    ).toBeInTheDocument();
  });

  it("decrypts and opens an emailed charity receipt in the browser", async () => {
    setMockResult("donor_receipt_aliases", {
      data: {
        user_id: USER_ID,
        alias: "abcd1234efgh5678ijkl",
        enabled: true,
        daily_limit: 25,
        created_at: "2027-01-10T12:00:00Z",
        updated_at: "2027-01-10T12:00:00Z",
      },
      error: null,
    });
    setMockResult("receipt_inbox", { data: [ITEM_1], error: null });

    const cipherBytes = new Uint8Array([1, 2, 3, 4]);
    const mockDownload = jest.fn(() =>
      Promise.resolve({
        data: { arrayBuffer: () => Promise.resolve(cipherBytes.buffer) },
        error: null,
      }),
    );
    const mockRemove = jest.fn(() =>
      Promise.resolve({ data: null, error: null }),
    );
    jest.mocked(supabase.storage.from).mockReturnValue({
      download: mockDownload,
      remove: mockRemove,
      upload: jest.fn(),
      getPublicUrl: jest.fn(),
    } as unknown as ReturnType<typeof supabase.storage.from>);

    const rawEml = [
      "From: Direct Relief <receipts@directrelief.org>",
      "Subject: Tax Receipt for your donation",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Direct Relief (EIN: 95-1831116)",
      "Donation Date: January 10, 2027",
      "Donation Amount: $75.00",
      "No goods or services were provided in exchange for this contribution.",
    ].join("\r\n");

    const decryptInboxEmail = jest.fn(() =>
      Promise.resolve(new TextEncoder().encode(rawEml)),
    );
    const onOpenReceipt = jest.fn<
      (read: ReadReceipt, row: ReceiptInboxRow) => void
    >();

    render(
      <EmailInboxPanel
        decryptInboxEmail={decryptInboxEmail}
        onOpenReceipt={onOpenReceipt}
        refreshToken={0}
      />,
    );

    const openBtn = await screen.findByRole("button", { name: /^open$/i });
    fireEvent.click(openBtn);

    await waitFor(() => {
      expect(onOpenReceipt).toHaveBeenCalledTimes(1);
    });
    expect(decryptInboxEmail).toHaveBeenCalledWith(ITEM_1.id, cipherBytes);
    const [readArg, rowArg] = onOpenReceipt.mock.calls[0];
    expect(rowArg.id).toBe(ITEM_1.id);
    expect(readArg.findings.eins).toContain("951831116");
    expect(readArg.findings.taxIds[0]?.id).toBe("951831116");
  });

  it("displays Gmail auto-forwarding verification emails cleanly with code and link and deletes on dismiss", async () => {
    setMockResult("donor_receipt_aliases", {
      data: {
        user_id: USER_ID,
        alias: "abcd1234efgh5678ijkl",
        enabled: true,
        daily_limit: 25,
        created_at: "2027-01-10T12:00:00Z",
        updated_at: "2027-01-10T12:00:00Z",
      },
      error: null,
    });
    setMockResult("receipt_inbox", { data: [ITEM_1], error: null });

    const cipherBytes = new Uint8Array([9, 8, 7]);
    const mockRemove = jest.fn(() =>
      Promise.resolve({ data: null, error: null }),
    );
    jest.mocked(supabase.storage.from).mockReturnValue({
      download: jest.fn(() =>
        Promise.resolve({
          data: { arrayBuffer: () => Promise.resolve(cipherBytes.buffer) },
          error: null,
        }),
      ),
      remove: mockRemove,
      upload: jest.fn(),
      getPublicUrl: jest.fn(),
    } as unknown as ReturnType<typeof supabase.storage.from>);

    const gmailRaw = [
      "From: Gmail Team <forwarding-noreply@google.com>",
      "Subject: (#849201345) Gmail Forwarding Confirmation - Receive Mail",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Confirmation code: 849201345",
      "Please click the link below to confirm:",
      "https://mail-settings.google.com/mail/vf-abc123def456",
    ].join("\r\n");

    const onOpenReceipt = jest.fn();
    render(
      <EmailInboxPanel
        decryptInboxEmail={() =>
          Promise.resolve(new TextEncoder().encode(gmailRaw))
        }
        onOpenReceipt={onOpenReceipt}
        refreshToken={0}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: /^open$/i }));

    expect(
      await screen.findByText(/gmail auto-forwarding verification/i),
    ).toBeInTheDocument();
    expect(screen.getByText("849201345")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /open confirmation link/i }),
    ).toHaveAttribute(
      "href",
      "https://mail-settings.google.com/mail/vf-abc123def456",
    );
    expect(onOpenReceipt).not.toHaveBeenCalled();

    const dismissButtons = screen.getAllByRole("button", { name: /dismiss/i });
    fireEvent.click(dismissButtons[0]);

    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith([ITEM_1.storage_path]);
    });
    await waitFor(() => {
      expect(
        screen.queryByText(/gmail auto-forwarding verification/i),
      ).not.toBeInTheDocument();
    });
  });

  it("turns off email import by deleting inbox files, inbox rows, and the alias", async () => {
    setMockResult("donor_receipt_aliases", {
      data: {
        user_id: USER_ID,
        alias: "abcd1234efgh5678ijkl",
        enabled: true,
        daily_limit: 25,
        created_at: "2027-01-10T12:00:00Z",
        updated_at: "2027-01-10T12:00:00Z",
      },
      error: null,
    });
    setMockResult("receipt_inbox", { data: [ITEM_1], error: null });

    const mockRemove = jest.fn(() =>
      Promise.resolve({ data: null, error: null }),
    );
    jest.mocked(supabase.storage.from).mockReturnValue({
      download: jest.fn(),
      remove: mockRemove,
      upload: jest.fn(),
      getPublicUrl: jest.fn(),
    } as unknown as ReturnType<typeof supabase.storage.from>);

    render(
      <EmailInboxPanel
        decryptInboxEmail={jest.fn()}
        onOpenReceipt={jest.fn()}
        refreshToken={0}
      />,
    );

    fireEvent.click(
      await screen.findByRole("button", { name: /turn off email import/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /turn off and delete inbox/i }),
    );

    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith([ITEM_1.storage_path]);
    });
    expect(
      await screen.findByRole("button", {
        name: /create private forwarding address/i,
      }),
    ).toBeInTheDocument();
  });
});
