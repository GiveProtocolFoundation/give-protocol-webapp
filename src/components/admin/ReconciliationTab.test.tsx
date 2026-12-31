import { describe, it, expect, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { supabase } from "@/lib/supabase";
import { ReconciliationTab } from "./ReconciliationTab";

type JestMock = ReturnType<typeof import("@jest/globals").jest.fn>;
const mockRpc = supabase.rpc as JestMock;

const MONTH = {
  sync: {
    covered_from: "2026-12-29T00:00:00Z",
    covered_until: "2027-01-31T09:20:00Z",
    last_error: null,
  },
  totals: { charged_cents: 9000, refunded_cents: 1000 },
  differences: [],
  batches: [],
  charities: [],
};
const BATCH = {
  batch_id: "55",
  last_at: "2027-01-05T00:00:00Z",
  transaction_count: 2,
  gross_cents: 8000,
  deposit_id: null,
  deposited_on: null,
  fee_cents: null,
  net_cents: null,
  bank_reference: null,
};

/** Makes the database return this month. */
function setMonth(changes: Record<string, unknown> = {}): void {
  mockRpc.mockResolvedValue({ data: { ...MONTH, ...changes }, error: null });
}

/** Types into a field. */
function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("ReconciliationTab", () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it("says when everything agrees", async () => {
    setMonth();
    render(<ReconciliationTab />);
    expect(
      await screen.findByText("No differences in what has been compared."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No card payments this month."),
    ).toBeInTheDocument();
  });

  it("explains a difference with both amounts", async () => {
    setMonth({
      differences: [
        {
          code: "gift_missing",
          reference: "987",
          occurred_at: "2027-01-05T00:00:00Z",
          expected_cents: 700,
          found_cents: null,
        },
      ],
    });
    render(<ReconciliationTab />);
    expect(
      await screen.findByText("Helcim charged a card, but no gift is recorded"),
    ).toBeInTheDocument();
    expect(screen.getByText("987")).toBeInTheDocument();
    expect(screen.getByText("$7.00")).toBeInTheDocument();
    expect(
      screen.queryByText("No differences in what has been compared."),
    ).not.toBeInTheDocument();
  });

  it("warns when Helcim could not be read", async () => {
    setMonth({ sync: { ...MONTH.sync, last_error: "Helcim is down" } });
    render(<ReconciliationTab />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("shows no old figures when a month cannot be loaded", async () => {
    setMonth();
    render(<ReconciliationTab />);
    await screen.findByText("No card payments this month.");
    mockRpc.mockResolvedValue({ data: null, error: { message: "Refused" } });
    type("Month (UTC)", "2027-02");
    expect(await screen.findByText("Refused")).toBeInTheDocument();
    expect(
      screen.queryByText("No card payments this month."),
    ).not.toBeInTheDocument();
  });

  it("saves a deposit in cents", async () => {
    setMonth({ batches: [BATCH] });
    render(<ReconciliationTab />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Enter deposit" }),
    );
    const save = screen.getByRole("button", { name: "Save deposit" });
    type("Date at the bank", "2027-01-07");
    type("Bank reference", " BANK-1 ");
    type("Sales (USD)", "80.00");
    type("Fees (USD)", "2.3x");
    expect(save).toBeDisabled();
    type("Fees (USD)", "2.32");
    fireEvent.click(save);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_record_processor_deposit", {
        p_batch_id: "55",
        p_deposited_on: "2027-01-07",
        p_gross_cents: 8000,
        p_fee_cents: 232,
        p_bank_reference: "BANK-1",
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Save deposit" }),
      ).not.toBeInTheDocument();
    });
  });

  it("voids a deposit", async () => {
    setMonth({
      batches: [
        {
          ...BATCH,
          deposit_id: "d1",
          deposited_on: "2027-01-07",
          fee_cents: 232,
          net_cents: 7768,
          bank_reference: "BANK-1",
        },
      ],
    });
    render(<ReconciliationTab />);
    expect(await screen.findByText("$77.68")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Void deposit" }));
    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("admin_void_processor_deposit", {
        p_deposit_id: "d1",
      });
    });
  });

  it("lists what each charity received and was granted", async () => {
    setMonth({
      charities: [
        {
          charity_id: "c1",
          charity_name: "Water Org",
          received_cents: 9000,
          refunded_cents: 1000,
          disputed_cents: 0,
          fees_cents: 40,
          granted_cents: 7960,
        },
      ],
    });
    render(<ReconciliationTab />);
    expect(await screen.findByText("Water Org")).toBeInTheDocument();
    expect(screen.getByText("$79.60")).toBeInTheDocument();
  });
});
