import { describe, it, expect, beforeEach } from "@jest/globals";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { supabase } from "@/lib/supabase";
import {
  createFiatForwardingRun,
  formatUsdCents,
  getCharityFiatBalances,
  getCharityFiatForwardingGrants,
  getFiatForwardingRunDetail,
  getPpaForwardingRules,
  listCharityFiatLedger,
  listFiatForwardingRuns,
  previewFiatForwardingRun,
  transitionFiatForwardingGrant,
  updatePpaForwardingRules,
} from "./adminFiatForwardingService";
import {
  ALLOWED_GRANT_TRANSITIONS,
  isValidGrantTransition,
} from "@/types/adminFiatForwarding";

const mockRpc = () =>
  supabase.rpc as ReturnType<typeof import("@jest/globals").jest.fn>;

describe("adminFiatForwardingService (GIV-1053 + GIV-1054)", () => {
  beforeEach(() => {
    mockRpc().mockReset();
  });

  describe("grant state machine", () => {
    it("allows pending -> approved -> sent -> settled and -> failed transitions", () => {
      expect(isValidGrantTransition("pending", "approved")).toBe(true);
      expect(isValidGrantTransition("pending", "failed")).toBe(true);
      expect(isValidGrantTransition("approved", "sent")).toBe(true);
      expect(isValidGrantTransition("approved", "failed")).toBe(true);
      expect(isValidGrantTransition("sent", "settled")).toBe(true);
      expect(isValidGrantTransition("sent", "failed")).toBe(true);
    });

    it("rejects skipping states or transitioning out of terminal states", () => {
      expect(isValidGrantTransition("pending", "sent")).toBe(false);
      expect(isValidGrantTransition("pending", "settled")).toBe(false);
      expect(isValidGrantTransition("approved", "settled")).toBe(false);
      expect(isValidGrantTransition("settled", "sent")).toBe(false);
      expect(isValidGrantTransition("settled", "failed")).toBe(false);
      expect(isValidGrantTransition("failed", "pending")).toBe(false);
      expect(ALLOWED_GRANT_TRANSITIONS.settled).toHaveLength(0);
      expect(ALLOWED_GRANT_TRANSITIONS.failed).toHaveLength(0);
    });
  });

  describe("formatUsdCents", () => {
    it("formats integer cents as USD currency", () => {
      expect(formatUsdCents(1000)).toBe("$10.00");
      expect(formatUsdCents(12550)).toBe("$125.50");
      expect(formatUsdCents(0)).toBe("$0.00");
    });
  });

  describe("GIV-1053 ledger RPCs", () => {
    it("maps admin_get_charity_fiat_balances rows", async () => {
      mockRpc().mockResolvedValue({
        data: [
          {
            fund_id: "fund-1",
            charity_id: "charity-1",
            charity_profile_id: "cp-1",
            charity_name: "Clean Water Org",
            fund_status: "inactive",
            cfia_acceptance_id: null,
            currency: "USD",
            total_contributions_cents: 50000,
            total_fees_cents: 500,
            total_refunds_cents: 0,
            held_disputes_cents: 1000,
            granted_cents: 10000,
            pending_cents: 5000,
            available_cents: 33500,
            net_ledger_balance_cents: 38500,
            entry_count: 4,
            activated_at: null,
          },
        ],
        error: null,
      });

      const balances = await getCharityFiatBalances();
      expect(supabase.rpc).toHaveBeenCalledWith(
        "admin_get_charity_fiat_balances",
        { p_charity_id: null },
      );
      expect(balances).toHaveLength(1);
      expect(balances[0].availableCents).toBe(33500);
      expect(balances[0].pendingCents).toBe(5000);
      expect(balances[0].grantedCents).toBe(10000);
      expect(balances[0].fundStatus).toBe("inactive");
    });

    it("lists paginated append-only ledger entries", async () => {
      mockRpc().mockResolvedValue({
        data: [
          {
            id: "le-1",
            fund_id: "fund-1",
            charity_id: "charity-1",
            entry_type: "contribution",
            amount_cents: 25000,
            currency: "USD",
            donation_id: "don-1",
            refund_id: null,
            dispute_id: null,
            disbursement_hold_id: null,
            external_reference: "TX-123",
            note: "Cleared contribution",
            metadata: {},
            occurred_at: "2026-11-01T00:00:00Z",
            recorded_by: "admin-1",
            created_at: "2026-11-01T00:00:00Z",
            total_count: 1,
          },
        ],
        error: null,
      });

      const res = await listCharityFiatLedger({
        charityId: "charity-1",
        entryType: "contribution",
      });
      expect(res.totalCount).toBe(1);
      expect(res.entries[0].entryType).toBe("contribution");
      expect(res.entries[0].amountCents).toBe(25000);
    });
  });

  describe("GIV-1054 PPA §6.4 rules & forwarding RPCs", () => {
    it("reads and updates PPA §6.4 rules", async () => {
      mockRpc().mockResolvedValueOnce({
        data: {
          min_grant_cents: 1000,
          holding_period_days: 14,
          typical_disbursement_min_days: 15,
          typical_disbursement_max_days: 45,
          allowed_currencies: ["USD"],
          currency_policy: "USD_ONLY",
        },
        error: null,
      });

      const rules = await getPpaForwardingRules();
      expect(rules.minGrantCents).toBe(1000);
      expect(rules.holdingPeriodDays).toBe(14);
      expect(rules.typicalDisbursementMinDays).toBe(15);
      expect(rules.typicalDisbursementMaxDays).toBe(45);
      expect(rules.allowedCurrencies).toEqual(["USD"]);

      mockRpc().mockResolvedValueOnce({
        data: {
          min_grant_cents: 1500,
          holding_period_days: 14,
          typical_disbursement_min_days: 15,
          typical_disbursement_max_days: 45,
          allowed_currencies: ["USD"],
        },
        error: null,
      });

      const updated = await updatePpaForwardingRules({
        minGrantCents: 1500,
        holdingPeriodDays: 14,
        typicalDisbursementMinDays: 15,
        typicalDisbursementMaxDays: 45,
      });
      expect(updated.minGrantCents).toBe(1500);
    });

    it("previews and creates a monthly forwarding run", async () => {
      mockRpc().mockResolvedValueOnce({
        data: [
          {
            charity_id: "charity-1",
            charity_name: "Clean Water Org",
            fund_id: "fund-1",
            fund_status: "inactive",
            currency: "USD",
            eligible_donation_count: 3,
            cleared_contributions_cents: 15000,
            active_dispute_holds_cents: 0,
            net_eligible_cents: 15000,
            meets_minimum: true,
            holding_cutoff_at: "2026-11-16T23:59:59Z",
            min_grant_cents: 1000,
          },
        ],
        error: null,
      });

      const preview = await previewFiatForwardingRun("2026-11-30T23:59:59Z");
      expect(preview).toHaveLength(1);
      expect(preview[0].meetsMinimum).toBe(true);

      mockRpc().mockResolvedValueOnce({
        data: {
          run_id: "run-1",
          period_label: "2026-11",
          grants_count: 1,
          total_net_grant_cents: 14700,
          ppa_rules_snapshot: {
            min_grant_cents: 1000,
            holding_period_days: 14,
            typical_disbursement_min_days: 15,
            typical_disbursement_max_days: 45,
            allowed_currencies: ["USD"],
          },
        },
        error: null,
      });

      const created = await createFiatForwardingRun({
        periodLabel: "2026-11",
        periodStart: "2026-11-01T00:00:00Z",
        periodEnd: "2026-11-30T23:59:59Z",
        feesByCharityCents: { "charity-1": 300 },
      });
      expect(created.runId).toBe("run-1");
      expect(created.totalNetGrantCents).toBe(14700);
    });

    it("lists runs, fetches detail, transitions a grant, and reads charity status", async () => {
      mockRpc().mockResolvedValueOnce({
        data: [
          {
            id: "run-1",
            period_label: "2026-11",
            period_start: "2026-11-01T00:00:00Z",
            period_end: "2026-11-30T23:59:59Z",
            status: "open",
            ppa_rules_snapshot: {
              min_grant_cents: 1000,
              holding_period_days: 14,
              typical_disbursement_min_days: 15,
              typical_disbursement_max_days: 45,
              allowed_currencies: ["USD"],
            },
            notes: null,
            created_by: "admin-1",
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
            grant_count: 1,
            pending_count: 1,
            approved_count: 0,
            sent_count: 0,
            settled_count: 0,
            failed_count: 0,
            total_cleared_cents: 15000,
            total_fees_cents: 300,
            total_net_grant_cents: 14700,
            total_count: 1,
          },
        ],
        error: null,
      });
      const list = await listFiatForwardingRuns();
      expect(list.totalCount).toBe(1);
      expect(list.runs[0].periodLabel).toBe("2026-11");

      mockRpc().mockResolvedValueOnce({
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
            notes: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-01T00:00:00Z",
          },
          grants: [],
          audit_log: [],
        },
        error: null,
      });
      const detail = await getFiatForwardingRunDetail("run-1");
      expect(detail.run.id).toBe("run-1");

      mockRpc().mockResolvedValueOnce({
        data: {
          id: "grant-1",
          run_id: "run-1",
          fund_id: "fund-1",
          charity_id: "charity-1",
          period_label: "2026-11",
          currency: "USD",
          cleared_contributions_cents: 15000,
          fees_cents: 300,
          dispute_holds_cents: 0,
          net_grant_cents: 14700,
          donation_count: 3,
          status: "sent",
          payment_method: "ach",
          payment_reference: "ACH-202611-001",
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
      const updatedGrant = await transitionFiatForwardingGrant({
        grantId: "grant-1",
        toStatus: "sent",
        paymentMethod: "ach",
        paymentReference: "ACH-202611-001",
      });
      expect(updatedGrant.status).toBe("sent");
      expect(updatedGrant.paymentMethod).toBe("ach");
      expect(updatedGrant.paymentReference).toBe("ACH-202611-001");

      mockRpc().mockResolvedValueOnce({
        data: [
          {
            id: "grant-1",
            run_id: "run-1",
            period_label: "2026-11",
            currency: "USD",
            cleared_contributions_cents: 15000,
            fees_cents: 300,
            dispute_holds_cents: 0,
            net_grant_cents: 14700,
            donation_count: 3,
            status: "sent",
            payment_method: "ach",
            payment_reference: "ACH-202611-001",
            failure_reason: null,
            approved_at: "2026-12-01T01:00:00Z",
            sent_at: "2026-12-02T01:00:00Z",
            settled_at: null,
            failed_at: null,
            created_at: "2026-12-01T00:00:00Z",
            updated_at: "2026-12-02T01:00:00Z",
          },
        ],
        error: null,
      });
      const charityGrants = await getCharityFiatForwardingGrants("charity-1");
      expect(charityGrants).toHaveLength(1);
      expect(charityGrants[0].status).toBe("sent");
    });
  });

  describe("SQL migration & edge function invariants", () => {
    it("verifies GIV-1053 migration defines append-only ledger, CFIA gate, and normalized disbursement_status", () => {
      const sql = readFileSync(
        resolve(
          process.cwd(),
          "supabase/migrations/20261204000001_giv1053_fiat_fund_ledger_and_disbursement_status.sql",
        ),
        "utf8",
      );
      expect(sql).toContain(
        "CREATE TABLE IF NOT EXISTS public.charity_fiat_funds",
      );
      expect(sql).toContain(
        "CREATE TABLE IF NOT EXISTS public.charity_fiat_ledger_entries",
      );
      expect(sql).toContain(
        "BEFORE UPDATE OR DELETE ON public.charity_fiat_ledger_entries",
      );
      expect(sql).toContain("'fiat_fund_cfia_activation_enabled'");
      expect(sql).toContain("'false'::jsonb");
      expect(sql).toContain("REFERENCES public.cfia_acceptances(id)");
      expect(sql).toContain(
        "CHECK (disbursement_status IN ('pending', 'approved', 'sent', 'settled', 'failed'))",
      );
    });

    it("verifies GIV-1054 migration defines forwarding workflow, state machine, immutable audit, and PPA §6.4 rules", () => {
      const sql = readFileSync(
        resolve(
          process.cwd(),
          "supabase/migrations/20261204000002_giv1054_monthly_fiat_forwarding_workflow.sql",
        ),
        "utf8",
      );
      expect(sql).toContain("'ppa_6_4_min_grant_cents'");
      expect(sql).toContain("'ppa_6_4_holding_period_days'");
      expect(sql).toContain("'ppa_6_4_typical_disbursement_min_days'");
      expect(sql).toContain("'ppa_6_4_typical_disbursement_max_days'");
      expect(sql).toContain(
        "CREATE TABLE IF NOT EXISTS public.fiat_forwarding_runs",
      );
      expect(sql).toContain(
        "CREATE TABLE IF NOT EXISTS public.fiat_forwarding_grants",
      );
      expect(sql).toContain(
        "CREATE TABLE IF NOT EXISTS public.fiat_forwarding_audit_log",
      );
      expect(sql).toContain(
        "BEFORE UPDATE OR DELETE ON public.fiat_forwarding_audit_log",
      );
      expect(sql).toContain(
        "BEFORE UPDATE OF status ON public.fiat_forwarding_grants",
      );
      expect(sql).toContain(
        "CREATE OR REPLACE FUNCTION public.get_charity_fiat_forwarding_grants",
      );
    });

    it("verifies Helcim and PayPal gifts are written with normalized disbursement_status 'pending'", () => {
      const helcim = readFileSync(
        resolve(process.cwd(), "supabase/functions/helcim-validate/index.ts"),
        "utf8",
      );
      // PayPal gifts are written by the record_paypal_gift database function.
      const paypal = readFileSync(
        resolve(
          process.cwd(),
          "supabase/migrations/20261223050000_paypal_gift_recording.sql",
        ),
        "utf8",
      );
      expect(helcim).toContain('disbursement_status: "pending"');
      expect(helcim).not.toContain('disbursement_status: "received"');
      expect(paypal).toMatch(
        /INSERT INTO public\.fiat_donations \([^;]*status, disbursement_status\s*\) VALUES \([^;]*'completed', 'pending'\s*\)/,
      );
    });
  });
});
