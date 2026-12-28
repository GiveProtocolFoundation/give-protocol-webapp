import { describe, it, expect, beforeEach } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  closeRecoveryInvoice,
  emailRecoveryInvoice,
  issueRecoveryInvoice,
  listCharityRecoveries,
  listRecoveryInvoices,
} from "./recoveryInvoiceService";

type JestMock = ReturnType<typeof import("@jest/globals").jest.fn>;
const mockRpc = supabase.rpc as JestMock;
const mockInvoke = supabase.functions.invoke as JestMock;

describe("recoveryInvoiceService", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockInvoke.mockReset();
  });

  it("maps what charities owe", async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          charity_id: "c1",
          charity_name: "Water",
          invoiceable_cents: 7960,
          outstanding_cents: 9000,
          waiting_gifts_cents: 100,
          owed_since: "2026-12-01T00:00:00Z",
          recover_by: "2027-01-30T00:00:00Z",
          covered_by_gifts: false,
          can_invoice: true,
        },
      ],
      error: null,
    });
    await expect(listCharityRecoveries()).resolves.toEqual([
      {
        charityId: "c1",
        charityName: "Water",
        invoiceableCents: 7960,
        waitingGiftsCents: 100,
        recoverBy: "2027-01-30T00:00:00Z",
        coveredByGifts: false,
        canInvoice: true,
      },
    ]);
  });

  it("asks for one charity's invoices, or everyone's", async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(listRecoveryInvoices("c1")).resolves.toEqual([]);
    await expect(listRecoveryInvoices()).resolves.toEqual([]);
    expect(mockRpc).toHaveBeenNthCalledWith(1, "list_recovery_invoices", {
      p_charity_id: "c1",
    });
    expect(mockRpc).toHaveBeenNthCalledWith(2, "list_recovery_invoices", {
      p_charity_id: null,
    });
  });

  it("issues and closes invoices", async () => {
    mockRpc.mockResolvedValue({ data: "inv-1", error: null });
    await expect(issueRecoveryInvoice("c1")).resolves.toBe("inv-1");
    await closeRecoveryInvoice("inv-1", "paid", "ACH-1");
    expect(mockRpc).toHaveBeenLastCalledWith("admin_close_recovery_invoice", {
      p_invoice_id: "inv-1",
      p_status: "paid",
      p_detail: "ACH-1",
    });
  });

  it("passes on why the database refused", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "Refused" } });
    await expect(issueRecoveryInvoice("c1")).rejects.toThrow("Refused");
    await expect(closeRecoveryInvoice("i", "void", "x")).rejects.toThrow(
      "Refused",
    );
    await expect(listCharityRecoveries()).rejects.toThrow("Refused");
    await expect(listRecoveryInvoices()).rejects.toThrow("Refused");
  });

  it("reports whether the email was sent", async () => {
    mockInvoke.mockResolvedValueOnce({ data: {}, error: null });
    await expect(emailRecoveryInvoice("inv-1")).resolves.toBe(true);
    expect(mockInvoke).toHaveBeenCalledWith("recovery-invoice-email", {
      body: { invoiceId: "inv-1" },
    });
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error("502") });
    await expect(emailRecoveryInvoice("inv-1")).resolves.toBe(false);
  });
});
