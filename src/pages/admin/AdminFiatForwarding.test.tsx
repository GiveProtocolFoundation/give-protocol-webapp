import { describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { supabase } from "@/lib/supabase";
import { AdminFiatForwarding } from "./AdminFiatForwarding";

const mockRpc = () =>
  supabase.rpc as ReturnType<typeof import("@jest/globals").jest.fn>;

describe("AdminFiatForwarding", () => {
  beforeEach(() => {
    mockRpc().mockReset();
    mockRpc().mockImplementation((fnName: string) => {
      if (fnName === "admin_list_fiat_forwarding_runs") {
        return Promise.resolve({
          data: [
            {
              id: "run-1",
              period_label: "2026-11",
              period_start: "2026-11-01T00:00:00Z",
              period_end: "2026-11-30T23:59:59Z",
              status: "in_progress",
              ppa_rules_snapshot: {
                min_grant_cents: 1000,
                holding_period_days: 14,
                typical_disbursement_min_days: 15,
                typical_disbursement_max_days: 45,
                allowed_currencies: ["USD"],
              },
              notes: "Nov batch",
              created_by: "admin-1",
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
              grant_count: 1,
              pending_count: 0,
              approved_count: 1,
              sent_count: 0,
              settled_count: 0,
              failed_count: 0,
              total_cleared_cents: 20000,
              total_fees_cents: 400,
              total_net_grant_cents: 19600,
              total_count: 1,
            },
          ],
          error: null,
        });
      }
      if (fnName === "admin_get_fiat_forwarding_rules") {
        return Promise.resolve({
          data: {
            min_grant_cents: 1000,
            holding_period_days: 14,
            typical_disbursement_min_days: 15,
            typical_disbursement_max_days: 45,
            allowed_currencies: ["USD"],
          },
          error: null,
        });
      }
      if (fnName === "admin_get_charity_fiat_balances") {
        return Promise.resolve({
          data: [
            {
              fund_id: "fund-1",
              charity_id: "charity-1",
              charity_profile_id: "cp-1",
              charity_name: "Clean Water Org",
              fund_status: "inactive",
              cfia_acceptance_id: null,
              currency: "USD",
              total_contributions_cents: 20000,
              total_fees_cents: 0,
              total_refunds_cents: 0,
              held_disputes_cents: 0,
              granted_cents: 0,
              pending_cents: 0,
              available_cents: 20000,
              net_ledger_balance_cents: 20000,
              entry_count: 2,
              activated_at: null,
            },
          ],
          error: null,
        });
      }
      if (fnName === "admin_list_charity_fiat_ledger") {
        return Promise.resolve({ data: [], error: null });
      }
      if (fnName === "admin_get_fiat_forwarding_run_detail") {
        return Promise.resolve({
          data: {
            run: {
              id: "run-1",
              period_label: "2026-11",
              period_start: "2026-11-01T00:00:00Z",
              period_end: "2026-11-30T23:59:59Z",
              status: "in_progress",
              ppa_rules_snapshot: {
                min_grant_cents: 1000,
                holding_period_days: 14,
                typical_disbursement_min_days: 15,
                typical_disbursement_max_days: 45,
                allowed_currencies: ["USD"],
              },
              notes: "Nov batch",
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
            grants: [
              {
                id: "grant-1",
                run_id: "run-1",
                fund_id: "fund-1",
                charity_id: "charity-1",
                charity_name: "Clean Water Org",
                fund_status: "inactive",
                period_label: "2026-11",
                currency: "USD",
                cleared_contributions_cents: 20000,
                fees_cents: 400,
                dispute_holds_cents: 0,
                net_grant_cents: 19600,
                donation_count: 2,
                status: "approved",
                payment_method: null,
                payment_reference: null,
                failure_reason: null,
                notes: null,
                approved_by: "admin-1",
                approved_at: "2026-12-01T01:00:00Z",
                sent_by: null,
                sent_at: null,
                settled_by: null,
                settled_at: null,
                failed_by: null,
                failed_at: null,
                ledger_entry_id: null,
                created_at: "2026-12-01T00:00:00Z",
                updated_at: "2026-12-01T01:00:00Z",
              },
            ],
            audit_log: [
              {
                id: "aud-1",
                grant_id: "grant-1",
                run_id: "run-1",
                charity_id: "charity-1",
                from_status: "pending",
                to_status: "approved",
                actor_id: "admin-1",
                payment_method: null,
                payment_reference: null,
                note: "Approved for Nov batch",
                metadata: {},
                created_at: "2026-12-01T01:00:00Z",
              },
            ],
          },
          error: null,
        });
      }
      if (fnName === "admin_transition_fiat_forwarding_grant") {
        return Promise.resolve({
          data: {
            id: "grant-1",
            run_id: "run-1",
            fund_id: "fund-1",
            charity_id: "charity-1",
            period_label: "2026-11",
            currency: "USD",
            cleared_contributions_cents: 20000,
            fees_cents: 400,
            dispute_holds_cents: 0,
            net_grant_cents: 19600,
            donation_count: 2,
            status: "sent",
            payment_method: "ach",
            payment_reference: "ACH-999",
            failure_reason: null,
            notes: null,
            approved_by: "admin-1",
            approved_at: "2026-12-01T01:00:00Z",
            sent_by: "admin-1",
            sent_at: "2026-12-02T01:00:00Z",
            settled_by: null,
            settled_at: null,
            failed_by: null,
            failed_at: null,
            ledger_entry_id: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-02T01:00:00Z",
          },
          error: null,
        });
      }
      if (fnName === "admin_preview_fiat_forwarding_run") {
        return Promise.resolve({
          data: [
            {
              charity_id: "page-1",
              charity_name: "Unclaimed Shelter",
              fund_id: null,
              fund_status: "unclaimed",
              currency: "USD",
              eligible_donation_count: 1,
              cleared_contributions_cents: 50000,
              active_dispute_holds_cents: 0,
              net_eligible_cents: 50000,
              meets_minimum: false,
              holding_cutoff_at: "2026-11-16T00:00:00Z",
              min_grant_cents: 1000,
            },
          ],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    });
  });

  it("renders forwarding runs, inspects detail, and opens ACH/wire transition modal", async () => {
    render(<AdminFiatForwarding />);

    await waitFor(() => {
      expect(screen.getByText("Monthly Fiat Forwarding")).toBeInTheDocument();
    });

    expect(screen.getByText("2026-11")).toBeInTheDocument();
    expect(screen.getByText("$196.00")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspect" }));

    await waitFor(() => {
      expect(screen.getByText("Clean Water Org")).toBeInTheDocument();
    });

    expect(screen.getByText(/Immutable Audit Log/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Mark Sent/i }));

    await waitFor(() => {
      expect(
        screen.getByLabelText(/Bank \/ Trace Reference/i),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Bank \/ Trace Reference/i), {
      target: { value: "ACH-999" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Mark as sent/i }));

    await waitFor(() => {
      expect(supabase.rpc).toHaveBeenCalledWith(
        "admin_transition_fiat_forwarding_grant",
        expect.objectContaining({
          p_grant_id: "grant-1",
          p_to_status: "sent",
          p_payment_method: "ach",
          p_payment_reference: "ACH-999",
        }),
      );
    });
  });

  it("switches to Fiat Fund Ledger and PPA §6.4 Rules tabs", async () => {
    render(<AdminFiatForwarding />);

    await waitFor(() => {
      expect(screen.getByText("Monthly Fiat Forwarding")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /Fiat Fund Ledger/i }));
    expect(
      screen.getByText(/Per-Charity Fiat Fund Balances/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Clean Water Org")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Refund Recovery/i }));
    expect(
      await screen.findByText("No charity owes anything."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /PPA §6\.4 Rules/i }));
    expect(
      screen.getByText(/PPA §6\.4 Fiat Forwarding Rules/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Minimum Net Grant/i)).toHaveValue(10);
    expect(screen.getByLabelText(/Minimum Clearing Period/i)).toHaveValue(14);
  });

  it("lists gifts to a charity without a verified account but cannot grant them", async () => {
    render(<AdminFiatForwarding />);

    fireEvent.click(
      await screen.findByRole("button", { name: /New Monthly Run/i }),
    );

    expect(await screen.findByText(/Unclaimed Shelter/)).toBeInTheDocument();
    expect(screen.getByText("$500.00")).toBeInTheDocument();
    expect(
      screen.getByText("No verified charity account (gifts wait)"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/rolls over/)).not.toBeInTheDocument();
  });
});
