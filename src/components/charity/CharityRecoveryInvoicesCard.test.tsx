import { describe, it, expect } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import type { RecoveryInvoice } from "@/types/recoveryInvoice";
import { CharityRecoveryInvoicesCard } from "./CharityRecoveryInvoicesCard";

const INVOICE: RecoveryInvoice = {
  id: "inv-1",
  invoiceNumber: "GPF-R-00001",
  charityId: "c1",
  charityName: "Water Org",
  amountCents: 9460,
  lines: [
    {
      holdId: "h1",
      kind: "refund",
      giftDate: "2026-10-05T12:00:00Z",
      amountCents: 7960,
    },
    {
      holdId: "h2",
      kind: "dispute_fee",
      giftDate: "2026-10-09T12:00:00Z",
      amountCents: 1500,
    },
  ],
  status: "issued",
  issuedAt: "2026-12-28T12:00:00Z",
  dueAt: "2027-01-27T12:00:00Z",
  emailedAt: null,
  paidAt: null,
  paymentReference: null,
  voidedAt: null,
  voidReason: null,
};

describe("CharityRecoveryInvoicesCard", () => {
  it("shows nothing without invoices", () => {
    const { container } = render(<CharityRecoveryInvoicesCard invoices={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows an open invoice, its lines and how to pay", () => {
    render(<CharityRecoveryInvoicesCard invoices={[INVOICE]} />);
    expect(screen.getByText(/GPF-R-00001 · Due/)).toBeInTheDocument();
    expect(screen.getByText("$94.60")).toBeInTheDocument();
    expect(screen.getByText("$79.60")).toBeInTheDocument();
    expect(screen.getByText(/Payment dispute fee/)).toBeInTheDocument();
    expect(screen.getByText(/payment instructions/)).toBeInTheDocument();
  });

  it("asks for nothing on closed invoices", () => {
    render(
      <CharityRecoveryInvoicesCard
        invoices={[
          { ...INVOICE, status: "paid" },
          { ...INVOICE, id: "inv-2", status: "void" },
        ]}
      />,
    );
    expect(screen.getByText(/· Paid/)).toBeInTheDocument();
    expect(screen.getByText(/nothing to pay/)).toBeInTheDocument();
    expect(screen.queryByText(/payment instructions/)).not.toBeInTheDocument();
  });
});
