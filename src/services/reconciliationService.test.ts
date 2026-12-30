import { describe, it, expect, beforeEach } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  getReconciliation,
  parseDollars,
  recordDeposit,
  voidDeposit,
} from "./reconciliationService";

type JestMock = ReturnType<typeof import("@jest/globals").jest.fn>;
const mockRpc = supabase.rpc as JestMock;

describe("reconciliationService", () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it("maps a month", async () => {
    const batch = {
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
    mockRpc.mockResolvedValue({
      data: {
        sync: { covered_from: "a", covered_until: "b", last_error: null },
        totals: { charged_cents: 9000, refunded_cents: 1000 },
        differences: [
          {
            code: "deposit_missing",
            reference: "55",
            occurred_at: "2027-01-05T00:00:00Z",
            expected_cents: 8000,
            found_cents: null,
          },
        ],
        batches: [
          batch,
          {
            ...batch,
            batch_id: "56",
            deposit_id: "d1",
            deposited_on: "2027-01-07",
            fee_cents: 232,
            net_cents: 7768,
            bank_reference: "BANK-1",
          },
        ],
        charities: [
          {
            charity_id: "c1",
            charity_name: "Water",
            received_cents: 9000,
            refunded_cents: 1000,
            disputed_cents: 0,
            fees_cents: 40,
            granted_cents: 7960,
          },
        ],
      },
      error: null,
    });

    const month = await getReconciliation("2027-01");

    expect(mockRpc).toHaveBeenCalledWith("admin_get_reconciliation", {
      p_month: "2027-01",
    });
    expect(month.chargedCents).toBe(9000);
    expect(month.differences[0]).toEqual({
      code: "deposit_missing",
      reference: "55",
      occurredAt: "2027-01-05T00:00:00Z",
      expectedCents: 8000,
      foundCents: null,
    });
    expect(month.batches.map(({ deposit }) => deposit)).toEqual([
      null,
      {
        id: "d1",
        depositedOn: "2027-01-07",
        feeCents: 232,
        netCents: 7768,
        bankReference: "BANK-1",
      },
    ]);
    expect(month.charities[0].grantedCents).toBe(7960);
  });

  it("passes on what the database refuses", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "Refused" } });
    const deposit = {
      batchId: "55",
      depositedOn: "2027-01-07",
      grossCents: 8000,
      feeCents: 232,
      bankReference: "BANK-1",
    };
    await expect(getReconciliation("2027-01")).rejects.toThrow("Refused");
    await expect(recordDeposit(deposit)).rejects.toThrow("Refused");
    await expect(voidDeposit("d1")).rejects.toThrow("Refused");
  });

  it.each([
    ["1,250.5", 125050],
    ["$0.07", 7],
    ["-30.00", -3000],
    ["19.99", 1999],
    ["0", 0],
    ["-0", 0],
    ["1.999", null],
    ["", null],
    ["12abc", null],
  ])("reads %s as %s cents", (text, cents) => {
    expect(parseDollars(text)).toBe(cents);
  });
});
