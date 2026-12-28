import { describe, it, expect, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { supabase } from "@/lib/supabase";
import { RecoveryInvoicesTab } from "./RecoveryInvoicesTab";

type JestMock = ReturnType<typeof import("@jest/globals").jest.fn>;
const mockRpc = supabase.rpc as JestMock;
const mockInvoke = supabase.functions.invoke as JestMock;

const RECOVERY = {
  charity_id: "c1",
  charity_name: "Water Org",
  invoiceable_cents: 7960,
  outstanding_cents: 7960,
  waiting_gifts_cents: 1000,
  owed_since: "2026-12-01T00:00:00Z",
  recover_by: "2027-01-30T00:00:00Z",
  covered_by_gifts: false,
  can_invoice: true,
};

const INVOICE = {
  id: "inv-1",
  invoice_number: "GPF-R-00001",
  charity_id: "c2",
  charity_name: "Food Org",
  amount_cents: 5000,
  line_items: [],
  status: "issued",
  issued_at: "2020-01-01T00:00:00Z",
  due_at: "2020-01-31T00:00:00Z",
  emailed_at: null,
  paid_at: null,
  payment_reference: null,
  voided_at: null,
  void_reason: null,
};

/** Makes the database return these rows. */
function setRows(recoveries: unknown[], invoices: unknown[]): void {
  const answers: Record<string, unknown> = {
    admin_list_charity_recoveries: recoveries,
    list_recovery_invoices: invoices,
    admin_issue_recovery_invoice: "inv-9",
  };
  mockRpc.mockImplementation((name: string) =>
    Promise.resolve({ data: answers[name] ?? null, error: null }),
  );
}

describe("RecoveryInvoicesTab", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockInvoke.mockReset();
    mockInvoke.mockResolvedValue({ data: {}, error: null });
  });

  it("says when nothing is owed", async () => {
    setRows([], []);
    render(<RecoveryInvoicesTab />);
    expect(
      await screen.findByText("No charity owes anything."),
    ).toBeInTheDocument();
    expect(screen.getByText("No invoices issued yet.")).toBeInTheDocument();
  });

  it("issues an invoice after confirmation and emails it", async () => {
    setRows([RECOVERY], []);
    render(<RecoveryInvoicesTab />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Issue invoice" }),
    );
    expect(screen.getByText(/Invoice Water Org for \$79\.60/)).toBeVisible();
    expect(mockRpc).not.toHaveBeenCalledWith(
      "admin_issue_recovery_invoice",
      expect.anything(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledWith("recovery-invoice-email", {
        body: { invoiceId: "inv-9" },
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("does not offer an invoice when the next grant covers the amount", async () => {
    setRows([{ ...RECOVERY, covered_by_gifts: true, can_invoice: false }], []);
    render(<RecoveryInvoicesTab />);
    expect(
      await screen.findByRole("button", { name: "Issue invoice" }),
    ).toBeDisabled();
    expect(screen.getByText(/Comes off the next grant/)).toBeInTheDocument();
  });

  it("records a payment with its reference", async () => {
    setRows([], [INVOICE]);
    render(<RecoveryInvoicesTab />);
    expect(await screen.findByText("Overdue")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mark paid" }));
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: " ACH-7 " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_close_recovery_invoice", {
        p_invoice_id: "inv-1",
        p_status: "paid",
        p_detail: "ACH-7",
      });
    });
  });

  it("emails an invoice again and offers nothing on closed ones", async () => {
    setRows(
      [{ ...RECOVERY, covered_by_gifts: true }],
      [
        INVOICE,
        { ...INVOICE, id: "p", status: "paid", payment_reference: "ACH-1" },
        { ...INVOICE, id: "v", status: "void", void_reason: "Wrong charity" },
      ],
    );
    render(<RecoveryInvoicesTab />);
    expect(await screen.findByText("Paid · ACH-1")).toBeInTheDocument();
    expect(screen.getByText("Void · Wrong charity")).toBeInTheDocument();
    expect(
      screen.getByText("Not recovered within 60 days"),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Void" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    await waitFor(() => {
      expect(mockInvoke).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps the dialog open when the database refuses", async () => {
    setRows([], [INVOICE]);
    render(<RecoveryInvoicesTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Void" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    mockRpc.mockResolvedValue({ data: null, error: { message: "Refused" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Confirm" })).toBeEnabled();
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
