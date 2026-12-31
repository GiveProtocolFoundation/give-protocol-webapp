import React, { useState, useEffect, useCallback, useRef } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ReconciliationTab } from "@/components/admin/ReconciliationTab";
import { RecoveryInvoicesTab } from "@/components/admin/RecoveryInvoicesTab";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useToast } from "@/contexts/ToastContext";
import { useTranslation } from "@/hooks/useTranslation";
import {
  createFiatForwardingRun,
  formatUsdCents,
  getCharityFiatBalances,
  getFiatForwardingRunDetail,
  getPpaForwardingRules,
  listCharityFiatLedger,
  listFiatForwardingRuns,
  previewFiatForwardingRun,
  transitionFiatForwardingGrant,
  updatePpaForwardingRules,
} from "@/services/adminFiatForwardingService";
import type {
  CharityFiatBalance,
  CharityFiatLedgerEntry,
  FiatDisbursementStatus,
  FiatForwardingAuditEntry,
  FiatForwardingGrant,
  FiatForwardingPaymentMethod,
  FiatForwardingPreviewItem,
  FiatForwardingRunDetail,
  FiatForwardingRunSummary,
  PpaForwardingRules,
} from "@/types/adminFiatForwarding";
import {
  ArrowRightLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Plus,
  ReceiptText,
  Scale,
  RefreshCw,
  Send,
  Settings,
  XCircle,
} from "lucide-react";

type ForwardingTab =
  "runs" | "ledger" | "recoveries" | "reconciliation" | "rules";

const GRANT_STATUS_STYLES: Record<FiatDisbursementStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  sent: "bg-indigo-100 text-indigo-800",
  settled: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
};

/** Status pill for forwarding grants and runs. */
function StatusPill({ status }: { status: string }) {
  const style =
    GRANT_STATUS_STYLES[status as FiatDisbursementStatus] ??
    "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200";
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${style}`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

/** Whether a charity in the preview can be paid in this run, and if not, why. */
function PreviewEligibility({ item }: { item: FiatForwardingPreviewItem }) {
  const { t } = useTranslation();

  if (item.meetsMinimum) {
    return (
      <span className="text-emerald-700 font-medium">
        {t("admin.fiatForwarding.eligible", "Eligible")}
      </span>
    );
  }
  if (item.fundStatus === "unclaimed") {
    return (
      <span className="text-amber-700">
        {t(
          "admin.fiatForwarding.unclaimed",
          "No verified charity account (gifts wait)",
        )}
      </span>
    );
  }
  return (
    <span className="text-amber-700">
      {t("admin.fiatForwarding.below", "Below {{min}} min (rolls over)", {
        min: formatUsdCents(item.minGrantCents),
      })}
    </span>
  );
}

/** Returns default YYYY-MM period label for the previous or current month. */
function getDefaultPeriodLabel(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/** Returns ISO start/end timestamps for a YYYY-MM period label. */
function getPeriodBounds(periodLabel: string): {
  periodStart: string;
  periodEnd: string;
} {
  const [yearStr, monthStr] = periodLabel.split("-");
  const year = Number(yearStr) || new Date().getUTCFullYear();
  const month = Number(monthStr) || new Date().getUTCMonth() + 1;
  const start = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0));
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));
  return {
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
  };
}

interface TransitionModalProps {
  grant: FiatForwardingGrant;
  targetStatus: FiatDisbursementStatus;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (_payload: {
    paymentMethod?: FiatForwardingPaymentMethod;
    paymentReference?: string;
    note?: string;
  }) => void;
}

/** Form body for recording ACH/wire details or failure reason on a state transition. */
function TransitionGrantForm({
  grant,
  targetStatus,
  submitting,
  onCancel,
  onConfirm,
}: TransitionModalProps) {
  const { t } = useTranslation();
  const [paymentMethod, setPaymentMethod] =
    useState<FiatForwardingPaymentMethod>(grant.paymentMethod ?? "ach");
  const [paymentReference, setPaymentReference] = useState(
    grant.paymentReference ?? "",
  );
  const [note, setNote] = useState("");

  const requiresMethodRef = targetStatus === "sent";
  const requiresFailureReason = targetStatus === "failed";

  const canSubmit =
    !submitting &&
    (!requiresMethodRef || paymentReference.trim().length > 0) &&
    (!requiresFailureReason || note.trim().length > 0);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!canSubmit) return;
      onConfirm({
        paymentMethod: requiresMethodRef ? paymentMethod : undefined,
        paymentReference: requiresMethodRef
          ? paymentReference.trim()
          : undefined,
        note: note.trim() || undefined,
      });
    },
    [
      canSubmit,
      note,
      onConfirm,
      paymentMethod,
      paymentReference,
      requiresMethodRef,
    ],
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {requiresMethodRef && (
        <>
          <div>
            <label
              htmlFor="forwarding-method"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t("admin.fiatForwarding.transferMethod", "Transfer Method")}
            </label>
            <select
              id="forwarding-method"
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(e.target.value as FiatForwardingPaymentMethod)
              }
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="ach">
                {t("admin.fiatForwarding.methodAch", "ACH")}
              </option>
              <option value="wire">
                {t("admin.fiatForwarding.methodWire", "Wire")}
              </option>
            </select>
          </div>
          <div>
            <label
              htmlFor="forwarding-reference"
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t(
                "admin.fiatForwarding.bankTraceReference",
                "Bank / Trace Reference *",
              )}
            </label>
            <Input
              id="forwarding-reference"
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder={t(
                "admin.fiatForwarding.referencePlaceholder",
                "e.g. ACH-202611-00421 or WIRE-FED-9918",
              )}
              required
            />
          </div>
        </>
      )}

      <div>
        <label
          htmlFor="forwarding-note"
          className="block text-sm font-medium text-gray-700 mb-1"
        >
          {requiresFailureReason
            ? t("admin.fiatForwarding.failureReasonLabel", "Failure Reason *")
            : t("admin.fiatForwarding.auditNoteLabel", "Audit Note")}
        </label>
        <Input
          id="forwarding-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            requiresFailureReason
              ? t(
                  "admin.fiatForwarding.failureReasonPlaceholder",
                  "Describe why the transfer failed (required)",
                )
              : t(
                  "admin.fiatForwarding.auditNotePlaceholder",
                  "Optional audit note",
                )
          }
          required={requiresFailureReason}
        />
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={submitting}
        >
          {t("common.cancel", "Cancel")}
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {submitting
            ? t("admin.fiatForwarding.saving", "Saving...")
            : t("admin.fiatForwarding.markAs", "Mark as {{status}}", {
                status: targetStatus,
              })}
        </Button>
      </div>
    </form>
  );
}

/** Modal dialog for recording ACH/wire details or failure reason on a state transition. */
function TransitionGrantModal({
  grant,
  targetStatus,
  submitting,
  onCancel,
  onConfirm,
}: TransitionModalProps) {
  const { t } = useTranslation();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="transition-grant-title"
    >
      <Card className="w-full max-w-md p-6 bg-white">
        <h3
          id="transition-grant-title"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          {t("admin.fiatForwarding.transitionGrantTo", "Transition Grant to")}{" "}
          <span className="capitalize">{targetStatus}</span>
        </h3>
        <p className="text-sm text-gray-600 mb-4">
          {grant.charityName} · {grant.periodLabel} ·{" "}
          {t("admin.fiatForwarding.netGrant", "Net grant")}{" "}
          <strong>{formatUsdCents(grant.netGrantCents)}</strong>
        </p>

        <TransitionGrantForm
          grant={grant}
          targetStatus={targetStatus}
          submitting={submitting}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </Card>
    </div>
  );
}

/** Action buttons for valid next transitions of a grant row. */
function GrantActionButtons({
  grant,
  onSelectTransition,
}: {
  grant: FiatForwardingGrant;
  onSelectTransition: (
    _grant: FiatForwardingGrant,
    _next: FiatDisbursementStatus,
  ) => void;
}) {
  const { t } = useTranslation();

  if (grant.status === "settled" || grant.status === "failed") {
    return (
      <span className="text-xs text-gray-400">
        {t("admin.fiatForwarding.terminal", "Terminal")}
      </span>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {grant.status === "pending" && (
        <Button size="sm" onClick={() => onSelectTransition(grant, "approved")}>
          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
          {t("admin.fiatForwarding.approve", "Approve")}
        </Button>
      )}
      {grant.status === "approved" && (
        <Button size="sm" onClick={() => onSelectTransition(grant, "sent")}>
          <Send className="h-3.5 w-3.5 mr-1" />
          {t("admin.fiatForwarding.markSent", "Mark Sent")}
        </Button>
      )}
      {grant.status === "sent" && (
        <Button size="sm" onClick={() => onSelectTransition(grant, "settled")}>
          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
          {t("admin.fiatForwarding.settle", "Settle")}
        </Button>
      )}
      <Button
        size="sm"
        variant="secondary"
        onClick={() => onSelectTransition(grant, "failed")}
      >
        <XCircle className="h-3.5 w-3.5 mr-1" />
        {t("admin.fiatForwarding.fail", "Fail")}
      </Button>
    </div>
  );
}

/** Header showing run period label, PPA §6.4 snapshot, and status. */
function RunDetailHeader({ run }: { run: FiatForwardingRunDetail["run"] }) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">
          {t("admin.fiatForwarding.run", "Run {{period}}", {
            period: run.periodLabel,
          })}
        </h2>
        <p className="text-xs text-gray-500">
          {t(
            "admin.fiatForwarding.ppaSnapshot",
            "PPA §6.4 snapshot: min {{min}} · {{days}}-day clearing · typical {{minDays}}–{{maxDays}} days · USD only",
            {
              min: formatUsdCents(run.ppaRulesSnapshot.minGrantCents),
              days: run.ppaRulesSnapshot.holdingPeriodDays,
              minDays: run.ppaRulesSnapshot.typicalDisbursementMinDays,
              maxDays: run.ppaRulesSnapshot.typicalDisbursementMaxDays,
            },
          )}
        </p>
      </div>
      <StatusPill status={run.status} />
    </div>
  );
}

/** Single grant row in the run detail table. */
function RunGrantRow({
  grant,
  onSelectTransition,
}: {
  grant: FiatForwardingGrant;
  onSelectTransition: (
    _grant: FiatForwardingGrant,
    _next: FiatDisbursementStatus,
  ) => void;
}) {
  const { t } = useTranslation();

  return (
    <tr className="border-t border-gray-100">
      <td className="py-3 px-3">
        <div className="font-medium text-gray-900">{grant.charityName}</div>
        <div className="text-xs text-gray-500">
          {t(
            "admin.fiatForwarding.donationFund",
            "{{count}} donation(s) · fund {{fundStatus}}",
            {
              count: grant.donationCount,
              fundStatus: grant.fundStatus,
            },
          )}
        </div>
      </td>
      <td className="py-3 px-3 text-right">
        {formatUsdCents(grant.clearedContributionsCents)}
      </td>
      <td className="py-3 px-3 text-right text-gray-500">
        {formatUsdCents(grant.feesCents)}
      </td>
      <td className="py-3 px-3 text-right font-semibold">
        {formatUsdCents(grant.netGrantCents)}
      </td>
      <td className="py-3 px-3">
        <StatusPill status={grant.status} />
      </td>
      <td className="py-3 px-3 text-xs text-gray-600">
        {grant.paymentMethod
          ? `${grant.paymentMethod.toUpperCase()} · ${grant.paymentReference ?? ""}`
          : "—"}
        {grant.failureReason && (
          <div className="text-red-600">{grant.failureReason}</div>
        )}
      </td>
      <td className="py-3 px-3">
        <GrantActionButtons
          grant={grant}
          onSelectTransition={onSelectTransition}
        />
      </td>
    </tr>
  );
}

/** Grants table shown inside the run detail panel. */
function RunGrantsTable({
  grants,
  onSelectTransition,
}: {
  grants: FiatForwardingGrant[];
  onSelectTransition: (
    _grant: FiatForwardingGrant,
    _next: FiatDisbursementStatus,
  ) => void;
}) {
  const { t } = useTranslation();

  return (
    <table className="min-w-full text-sm overflow-x-auto">
      <thead>
        <tr className="text-left text-xs font-medium text-gray-500 uppercase bg-gray-50">
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.charity", "Charity")}
          </th>
          <th scope="col" className="py-2.5 px-3 text-right">
            {t("admin.fiatForwarding.cleared", "Cleared")}
          </th>
          <th scope="col" className="py-2.5 px-3 text-right">
            {t("admin.fiatForwarding.fees", "Fees")}
          </th>
          <th scope="col" className="py-2.5 px-3 text-right">
            {t("admin.fiatForwarding.netGrantColumn", "Net Grant")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.status", "Status")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.methodRef", "Method / Ref")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.actions", "Actions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {grants.map((grant) => (
          <RunGrantRow
            key={grant.id}
            grant={grant}
            onSelectTransition={onSelectTransition}
          />
        ))}
      </tbody>
    </table>
  );
}

/** Detail panel showing grants and immutable audit log for a selected monthly run. */
function RunDetailPanel({
  detail,
  onSelectTransition,
}: {
  detail: FiatForwardingRunDetail;
  onSelectTransition: (
    _grant: FiatForwardingGrant,
    _next: FiatDisbursementStatus,
  ) => void;
}) {
  const { t } = useTranslation();
  const { run, grants, auditLog } = detail;

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <RunDetailHeader run={run} />
        <RunGrantsTable
          grants={grants}
          onSelectTransition={onSelectTransition}
        />
      </Card>

      <Card className="p-6">
        <h3 className="text-base font-semibold text-gray-900 mb-3">
          {t(
            "admin.fiatForwarding.auditLog",
            "Immutable Audit Log ({{count}})",
            {
              count: auditLog.length,
            },
          )}
        </h3>
        <AuditLogTable entries={auditLog} />
      </Card>
    </div>
  );
}

/** Read-only immutable audit log table. */
function AuditLogTable({ entries }: { entries: FiatForwardingAuditEntry[] }) {
  const { t } = useTranslation();

  if (entries.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        {t(
          "admin.fiatForwarding.noAuditEntries",
          "No audit entries recorded yet.",
        )}
      </p>
    );
  }
  return (
    <table className="min-w-full text-xs overflow-x-auto">
      <thead>
        <tr className="text-left text-gray-500 uppercase bg-gray-50">
          <th scope="col" className="py-2 px-3">
            {t("admin.fiatForwarding.timestamp", "Timestamp")}
          </th>
          <th scope="col" className="py-2 px-3">
            {t("admin.fiatForwarding.transition", "Transition")}
          </th>
          <th scope="col" className="py-2 px-3">
            {t("admin.fiatForwarding.methodRef", "Method / Ref")}
          </th>
          <th scope="col" className="py-2 px-3">
            {t("admin.fiatForwarding.note", "Note")}
          </th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id} className="border-t border-gray-100">
            <td className="py-2 px-3 text-gray-500 whitespace-nowrap">
              {new Date(entry.createdAt).toLocaleString()}
            </td>
            <td className="py-2 px-3 font-medium text-gray-900">
              {entry.fromStatus ?? t("admin.fiatForwarding.created", "created")}{" "}
              → {entry.toStatus}
            </td>
            <td className="py-2 px-3 text-gray-600">
              {entry.paymentMethod
                ? `${entry.paymentMethod.toUpperCase()} ${entry.paymentReference ?? ""}`
                : "—"}
            </td>
            <td className="py-2 px-3 text-gray-600">{entry.note ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Tab showing GIV-1053 per-charity derived balances and append-only ledger entries. */
function LedgerBalancesTab({
  balances,
  entries,
}: {
  balances: CharityFiatBalance[];
  entries: CharityFiatLedgerEntry[];
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">
          {t(
            "admin.fiatForwarding.fundBalances",
            "Per-Charity Fiat Fund Balances (GIV-1053)",
          )}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {t(
            "admin.fiatForwarding.fundBalancesDesc",
            "Derived directly from posted append-only ledger entries. Fund activation is gated on recorded PPA acceptance.",
          )}
        </p>

        {balances.length === 0 ? (
          <p className="text-sm text-gray-500">
            {t(
              "admin.fiatForwarding.noFunds",
              "No charity fiat funds recorded yet.",
            )}
          </p>
        ) : (
          <table className="min-w-full text-sm overflow-x-auto">
            <thead>
              <tr className="text-left text-xs font-medium text-gray-500 uppercase bg-gray-50">
                <th scope="col" className="py-2.5 px-3">
                  {t("admin.fiatForwarding.charity", "Charity")}
                </th>
                <th scope="col" className="py-2.5 px-3">
                  {t("admin.fiatForwarding.fundPpa", "Fund / PPA")}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t("admin.fiatForwarding.available", "Available")}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t("admin.fiatForwarding.pending14d", "Pending (<14d)")}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t("admin.fiatForwarding.heldDisputes", "Held (Disputes)")}
                </th>
                <th scope="col" className="py-2.5 px-3 text-right">
                  {t("admin.fiatForwarding.granted", "Granted")}
                </th>
              </tr>
            </thead>
            <tbody>
              {balances.map((b) => (
                <tr key={b.fundId} className="border-t border-gray-100">
                  <td className="py-2.5 px-3 font-medium text-gray-900">
                    {b.charityName}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusPill status={b.fundStatus} />
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                    {formatUsdCents(b.availableCents)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-amber-700">
                    {formatUsdCents(b.pendingCents)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-red-700">
                    {formatUsdCents(b.heldDisputesCents)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-gray-700">
                    {formatUsdCents(b.grantedCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="p-6">
        <h3 className="text-base font-semibold text-gray-900 mb-3">
          {t(
            "admin.fiatForwarding.ledgerEntries",
            "Recent Append-Only Ledger Entries ({{count}})",
            { count: entries.length },
          )}
        </h3>
        {entries.length === 0 ? (
          <p className="text-sm text-gray-500">
            {t(
              "admin.fiatForwarding.noLedgerEntries",
              "No ledger entries posted yet.",
            )}
          </p>
        ) : (
          <table className="min-w-full text-xs overflow-x-auto">
            <thead>
              <tr className="text-left text-gray-500 uppercase bg-gray-50">
                <th scope="col" className="py-2 px-3">
                  {t("admin.fiatForwarding.occurred", "Occurred")}
                </th>
                <th scope="col" className="py-2 px-3">
                  {t("admin.fiatForwarding.type", "Type")}
                </th>
                <th scope="col" className="py-2 px-3 text-right">
                  {t("admin.fiatForwarding.amount", "Amount")}
                </th>
                <th scope="col" className="py-2 px-3">
                  {t("admin.fiatForwarding.reference", "Reference")}
                </th>
                <th scope="col" className="py-2 px-3">
                  {t("admin.fiatForwarding.note", "Note")}
                </th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-t border-gray-100">
                  <td className="py-2 px-3 text-gray-500 whitespace-nowrap">
                    {new Date(entry.occurredAt).toLocaleString()}
                  </td>
                  <td className="py-2 px-3 font-medium capitalize">
                    {entry.entryType.replace("_", " ")}
                  </td>
                  <td className="py-2 px-3 text-right font-mono">
                    {formatUsdCents(entry.amountCents)}
                  </td>
                  <td className="py-2 px-3 text-gray-600 font-mono">
                    {entry.externalReference ?? "—"}
                  </td>
                  <td className="py-2 px-3 text-gray-600">
                    {entry.note ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

/** Tab for inspecting and configuring PPA §6.4 rules. */
function PpaRulesTab({
  rules,
  onSave,
  saving,
}: {
  rules: PpaForwardingRules;
  onSave: (_updated: {
    minGrantCents: number;
    holdingPeriodDays: number;
    typicalDisbursementMinDays: number;
    typicalDisbursementMaxDays: number;
  }) => Promise<void>;
  saving: boolean;
}) {
  const { t } = useTranslation();
  const [minGrantDollars, setMinGrantDollars] = useState(
    String(rules.minGrantCents / 100),
  );
  const [holdingDays, setHoldingDays] = useState(
    String(rules.holdingPeriodDays),
  );
  const [typicalMin, setTypicalMin] = useState(
    String(rules.typicalDisbursementMinDays),
  );
  const [typicalMax, setTypicalMax] = useState(
    String(rules.typicalDisbursementMaxDays),
  );

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      await onSave({
        minGrantCents: Math.round(Number(minGrantDollars) * 100),
        holdingPeriodDays: Number(holdingDays),
        typicalDisbursementMinDays: Number(typicalMin),
        typicalDisbursementMaxDays: Number(typicalMax),
      });
    },
    [holdingDays, minGrantDollars, onSave, typicalMax, typicalMin],
  );

  return (
    <Card className="p-6 max-w-2xl">
      <h2 className="text-lg font-semibold text-gray-900 mb-1">
        {t("admin.fiatForwarding.ppaRules", "PPA §6.4 Fiat Forwarding Rules")}
      </h2>
      <p className="text-sm text-gray-500 mb-6">
        {t(
          "admin.fiatForwarding.ppaRulesDesc",
          "Each monthly forwarding run records an immutable snapshot of these rules at creation time.",
        )}
      </p>

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 sm:grid-cols-2 gap-4"
      >
        <div>
          <label
            htmlFor="ppa-min-grant"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("admin.fiatForwarding.minNetGrant", "Minimum Net Grant (USD)")}
          </label>
          <Input
            id="ppa-min-grant"
            type="number"
            min="1"
            step="0.01"
            value={minGrantDollars}
            onChange={(e) => setMinGrantDollars(e.target.value)}
            required
          />
        </div>
        <div>
          <label
            htmlFor="ppa-holding-days"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t(
              "admin.fiatForwarding.minClearingPeriod",
              "Minimum Clearing Period (days)",
            )}
          </label>
          <Input
            id="ppa-holding-days"
            type="number"
            min="0"
            step="1"
            value={holdingDays}
            onChange={(e) => setHoldingDays(e.target.value)}
            required
          />
        </div>
        <div>
          <label
            htmlFor="ppa-typical-min"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t(
              "admin.fiatForwarding.typicalMin",
              "Typical Disbursement Window Min (days)",
            )}
          </label>
          <Input
            id="ppa-typical-min"
            type="number"
            min="1"
            step="1"
            value={typicalMin}
            onChange={(e) => setTypicalMin(e.target.value)}
            required
          />
        </div>
        <div>
          <label
            htmlFor="ppa-typical-max"
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t(
              "admin.fiatForwarding.typicalMax",
              "Typical Disbursement Window Max (days)",
            )}
          </label>
          <Input
            id="ppa-typical-max"
            type="number"
            min="1"
            step="1"
            value={typicalMax}
            onChange={(e) => setTypicalMax(e.target.value)}
            required
          />
        </div>

        <div className="rounded-md bg-gray-50 p-3 text-sm text-gray-700 sm:col-span-2">
          <strong>
            {t("admin.fiatForwarding.currencyPolicy", "Currency Policy:")}
          </strong>{" "}
          {t(
            "admin.fiatForwarding.currencyPolicyDesc",
            "USD only (enforced at database and RPC layers per PPA §6.4).",
          )}
        </div>

        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" disabled={saving}>
            {saving
              ? t("admin.fiatForwarding.saving", "Saving...")
              : t("admin.fiatForwarding.saveRules", "Save PPA §6.4 Rules")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/**
 * Admin page for the Monthly Fiat-Forwarding Workflow (MVP-OPS-02 / GIV-1054)
 * and Per-Charity Fiat Fund Ledger (MVP-OPS-05 / GIV-1053).
 *
 * Manual-at-MVP: provides batch creation, PPA §6.4 rule enforcement/config,
 * ACH/wire reference recording, pending -> approved -> sent -> settled/failed
 * state transitions, immutable audit log, and derived ledger balances.
 */
export const AdminFiatForwarding: React.FC = () => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const [activeTab, setActiveTab] = useState<ForwardingTab>("runs");
  const [loading, setLoading] = useState(true);
  const [runs, setRuns] = useState<FiatForwardingRunSummary[]>([]);
  const [selectedRunDetail, setSelectedRunDetail] =
    useState<FiatForwardingRunDetail | null>(null);
  const [balances, setBalances] = useState<CharityFiatBalance[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<CharityFiatLedgerEntry[]>(
    [],
  );
  const [rules, setRules] = useState<PpaForwardingRules>({
    minGrantCents: 1000,
    holdingPeriodDays: 14,
    typicalDisbursementMinDays: 15,
    typicalDisbursementMaxDays: 45,
    allowedCurrencies: ["USD"],
    currencyPolicy: "USD_ONLY",
  });

  // New run creation state
  const [showNewRun, setShowNewRun] = useState(false);
  const [periodLabel, setPeriodLabel] = useState(getDefaultPeriodLabel);
  const [runNotes, setRunNotes] = useState("");
  const [previewItems, setPreviewItems] = useState<FiatForwardingPreviewItem[]>(
    [],
  );
  const [feesByCharityDollars, setFeesByCharityDollars] = useState<
    Record<string, string>
  >({});
  const [creatingRun, setCreatingRun] = useState(false);
  const [savingRules, setSavingRules] = useState(false);

  // Grant transition modal state
  const [transitionTarget, setTransitionTarget] = useState<{
    grant: FiatForwardingGrant;
    nextStatus: FiatDisbursementStatus;
  } | null>(null);
  const [transitioning, setTransitioning] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [runsRes, rulesRes, balancesRes, ledgerRes] = await Promise.all([
        listFiatForwardingRuns(25, 0),
        getPpaForwardingRules(),
        getCharityFiatBalances(),
        listCharityFiatLedger({ limit: 50, offset: 0 }),
      ]);
      setRuns(runsRes.runs);
      setRules(rulesRes);
      setBalances(balancesRes);
      setLedgerEntries(ledgerRes.entries);
    } catch (error) {
      showToastRef.current(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to load fiat forwarding data",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleOpenRunDetail = useCallback(
    async (runId: string) => {
      try {
        const detail = await getFiatForwardingRunDetail(runId);
        setSelectedRunDetail(detail);
      } catch (error) {
        showToast(
          "error",
          error instanceof Error
            ? error.message
            : "Failed to load forwarding run detail",
        );
      }
    },
    [showToast],
  );

  const handlePreviewNewRun = useCallback(async () => {
    setShowNewRun(true);
    try {
      const { periodEnd } = getPeriodBounds(periodLabel);
      const items = await previewFiatForwardingRun(periodEnd);
      setPreviewItems(items);
    } catch (error) {
      showToast(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to preview eligible charities",
      );
    }
  }, [periodLabel, showToast]);

  const handleCreateRun = useCallback(async () => {
    setCreatingRun(true);
    try {
      const { periodStart, periodEnd } = getPeriodBounds(periodLabel);
      const feesByCharityCents: Record<string, number> = {};
      for (const [charityId, dollars] of Object.entries(feesByCharityDollars)) {
        const cents = Math.round(Number(dollars || 0) * 100);
        if (cents > 0) {
          feesByCharityCents[charityId] = cents;
        }
      }
      const created = await createFiatForwardingRun({
        periodLabel,
        periodStart,
        periodEnd,
        feesByCharityCents,
        notes: runNotes.trim() || undefined,
      });
      showToast(
        "success",
        `Created run ${created.periodLabel} with ${created.grantsCount} grant(s) totaling ${formatUsdCents(created.totalNetGrantCents)}`,
      );
      setShowNewRun(false);
      setRunNotes("");
      setFeesByCharityDollars({});
      await loadAll();
      await handleOpenRunDetail(created.runId);
    } catch (error) {
      showToast(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to create monthly forwarding run",
      );
    } finally {
      setCreatingRun(false);
    }
  }, [
    feesByCharityDollars,
    handleOpenRunDetail,
    loadAll,
    periodLabel,
    runNotes,
    showToast,
  ]);

  const handleConfirmTransition = useCallback(
    async (payload: {
      paymentMethod?: FiatForwardingPaymentMethod;
      paymentReference?: string;
      note?: string;
    }) => {
      if (!transitionTarget) return;
      setTransitioning(true);
      try {
        await transitionFiatForwardingGrant({
          grantId: transitionTarget.grant.id,
          toStatus: transitionTarget.nextStatus,
          paymentMethod: payload.paymentMethod,
          paymentReference: payload.paymentReference,
          note: payload.note,
        });
        showToast("success", `Grant updated to ${transitionTarget.nextStatus}`);
        const currentRunId = transitionTarget.grant.runId;
        setTransitionTarget(null);
        await loadAll();
        await handleOpenRunDetail(currentRunId);
      } catch (error) {
        showToast(
          "error",
          error instanceof Error
            ? error.message
            : "Failed to transition grant status",
        );
      } finally {
        setTransitioning(false);
      }
    },
    [handleOpenRunDetail, loadAll, showToast, transitionTarget],
  );

  const handleSaveRules = useCallback(
    async (updated: {
      minGrantCents: number;
      holdingPeriodDays: number;
      typicalDisbursementMinDays: number;
      typicalDisbursementMaxDays: number;
    }) => {
      setSavingRules(true);
      try {
        const persisted = await updatePpaForwardingRules(updated);
        setRules(persisted);
        showToast("success", "PPA §6.4 forwarding rules updated");
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : "Failed to save rules",
        );
      } finally {
        setSavingRules(false);
      }
    },
    [showToast],
  );

  const handleShowRecoveries = useCallback(() => {
    setActiveTab("recoveries");
  }, []);
  const handleShowReconciliation = useCallback(() => {
    setActiveTab("reconciliation");
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center items-center py-16">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("admin.fiatForwarding.title", "Monthly Fiat Forwarding")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t(
              "admin.fiatForwarding.subtitle",
              "Manual-at-MVP monthly ACH/wire batch workflow · PPA §6.4 ({{min}} min · ≥{{days}}d clearing · {{minDays}}–{{maxDays}}d typical · USD only)",
              {
                min: formatUsdCents(rules.minGrantCents),
                days: rules.holdingPeriodDays,
                minDays: rules.typicalDisbursementMinDays,
                maxDays: rules.typicalDisbursementMaxDays,
              },
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={loadAll}>
            <RefreshCw className="h-4 w-4 mr-1.5" />
            {t("admin.fiatForwarding.refresh", "Refresh")}
          </Button>
          <Button onClick={handlePreviewNewRun}>
            <Plus className="h-4 w-4 mr-1.5" />
            {t("admin.fiatForwarding.newMonthlyRun", "New Monthly Run")}
          </Button>
        </div>
      </div>

      {/* Tab selector */}
      <div className="flex gap-2 border-b border-gray-200 pb-2" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "runs"}
          onClick={() => setActiveTab("runs")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
            activeTab === "runs"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "text-gray-600 hover:bg-gray-100 dark:hover:bg-white/10"
          }`}
        >
          <ArrowRightLeft className="h-4 w-4" />
          {t(
            "admin.fiatForwarding.forwardingRuns",
            "Forwarding Runs ({{count}})",
            {
              count: runs.length,
            },
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "ledger"}
          onClick={() => setActiveTab("ledger")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
            activeTab === "ledger"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "text-gray-600 hover:bg-gray-100 dark:hover:bg-white/10"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          {t(
            "admin.fiatForwarding.fiatFundLedger",
            "Fiat Fund Ledger ({{count}})",
            {
              count: balances.length,
            },
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "recoveries"}
          onClick={handleShowRecoveries}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
            activeTab === "recoveries"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "text-gray-600 hover:bg-gray-100 dark:hover:bg-white/10"
          }`}
        >
          <ReceiptText className="h-4 w-4" />
          {t("admin.recoveries.tab", "Refund Recovery")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "reconciliation"}
          onClick={handleShowReconciliation}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
            activeTab === "reconciliation"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "text-gray-600 hover:bg-gray-100 dark:hover:bg-white/10"
          }`}
        >
          <Scale className="h-4 w-4" />
          {t("admin.reconciliation.tab", "Reconciliation")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "rules"}
          onClick={() => setActiveTab("rules")}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium ${
            activeTab === "rules"
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "text-gray-600 hover:bg-gray-100 dark:hover:bg-white/10"
          }`}
        >
          <Settings className="h-4 w-4" />
          {t("admin.fiatForwarding.ppaRulesTab", "PPA §6.4 Rules")}
        </button>
      </div>

      {/* New monthly run preview & creation drawer */}
      {showNewRun && (
        <Card className="p-6 border-2 border-emerald-200">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-gray-900">
              {t(
                "admin.fiatForwarding.createRun",
                "Create Monthly Forwarding Run",
              )}
            </h2>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowNewRun(false)}
            >
              {t("admin.fiatForwarding.close", "Close")}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            <div>
              <label
                htmlFor="run-period-label"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t("admin.fiatForwarding.periodLabel", "Period (YYYY-MM)")}
              </label>
              <Input
                id="run-period-label"
                value={periodLabel}
                onChange={(e) => setPeriodLabel(e.target.value)}
                placeholder="2026-11"
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="run-notes"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t("admin.fiatForwarding.batchNotes", "Batch Notes")}
              </label>
              <Input
                id="run-notes"
                value={runNotes}
                onChange={(e) => setRunNotes(e.target.value)}
                placeholder={t(
                  "admin.fiatForwarding.batchNotesPlaceholder",
                  "Optional operator notes for this monthly batch",
                )}
              />
            </div>
          </div>

          {previewItems.length === 0 ? (
            <p className="text-sm text-gray-500 py-3">
              {t(
                "admin.fiatForwarding.noCleared",
                "No cleared USD contributions older than {{days}} days are currently awaiting forwarding.",
                { days: rules.holdingPeriodDays },
              )}
            </p>
          ) : (
            <table className="min-w-full text-sm overflow-x-auto mb-4">
              <thead>
                <tr className="text-left text-xs font-medium text-gray-500 uppercase bg-gray-50">
                  <th scope="col" className="py-2 px-3">
                    {t("admin.fiatForwarding.charity", "Charity")}
                  </th>
                  <th scope="col" className="py-2 px-3 text-right">
                    {t("admin.fiatForwarding.clearedUsd", "Cleared USD")}
                  </th>
                  <th scope="col" className="py-2 px-3 text-right">
                    {t("admin.fiatForwarding.holds", "Holds")}
                  </th>
                  <th scope="col" className="py-2 px-3 text-right">
                    {t("admin.fiatForwarding.feesUsd", "Fees (USD)")}
                  </th>
                  <th scope="col" className="py-2 px-3">
                    {t("admin.fiatForwarding.ppaStatus", "PPA §6.4 Status")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {previewItems.map((item) => (
                  <tr key={item.charityId} className="border-t border-gray-100">
                    <td className="py-2 px-3 font-medium">
                      {item.charityName} ({item.eligibleDonationCount})
                    </td>
                    <td className="py-2 px-3 text-right">
                      {formatUsdCents(item.clearedContributionsCents)}
                    </td>
                    <td className="py-2 px-3 text-right text-red-600">
                      {formatUsdCents(item.activeDisputeHoldsCents)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={t(
                          "admin.fiatForwarding.feesFor",
                          "Fees for {{charity}}",
                          { charity: item.charityName },
                        )}
                        value={feesByCharityDollars[item.charityId] ?? "0"}
                        onChange={(e) =>
                          setFeesByCharityDollars((prev) => ({
                            ...prev,
                            [item.charityId]: e.target.value,
                          }))
                        }
                        className="w-24 text-right ml-auto"
                      />
                    </td>
                    <td className="py-2 px-3 text-xs">
                      <PreviewEligibility item={item} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={handlePreviewNewRun}>
              {t("admin.fiatForwarding.refreshPreview", "Refresh Preview")}
            </Button>
            <Button
              onClick={handleCreateRun}
              disabled={
                creatingRun || !previewItems.some((item) => item.meetsMinimum)
              }
            >
              {creatingRun
                ? t("admin.fiatForwarding.creatingRun", "Creating Run...")
                : t(
                    "admin.fiatForwarding.createRunButton",
                    "Create Monthly Run",
                  )}
            </Button>
          </div>
        </Card>
      )}

      {/* Tab 1: Monthly Forwarding Runs */}
      {activeTab === "runs" && (
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex items-center gap-2 mb-4">
              <ClipboardList className="h-5 w-5 text-emerald-600" />
              <h2 className="text-lg font-semibold text-gray-900">
                {t(
                  "admin.fiatForwarding.monthlyRuns",
                  "Monthly Forwarding Runs",
                )}
              </h2>
            </div>

            {runs.length === 0 ? (
              <p className="text-sm text-gray-500">
                {t(
                  "admin.fiatForwarding.noRuns",
                  "No monthly forwarding runs created yet. Click “New Monthly Run” to preview eligible cleared contributions.",
                )}
              </p>
            ) : (
              <table className="min-w-full text-sm overflow-x-auto">
                <thead>
                  <tr className="text-left text-xs font-medium text-gray-500 uppercase bg-gray-50">
                    <th scope="col" className="py-2.5 px-3">
                      {t("admin.fiatForwarding.periodColumn", "Period")}
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      {t("admin.fiatForwarding.status", "Status")}
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-right">
                      {t("admin.fiatForwarding.grants", "Grants")}
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-right">
                      {t("admin.fiatForwarding.netTotal", "Net Total")}
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      {t("admin.fiatForwarding.progress", "Progress")}
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      {t("admin.fiatForwarding.action", "Action")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.id} className="border-t border-gray-100">
                      <td className="py-3 px-3 font-medium text-gray-900">
                        {run.periodLabel}
                      </td>
                      <td className="py-3 px-3">
                        <StatusPill status={run.status} />
                      </td>
                      <td className="py-3 px-3 text-right">{run.grantCount}</td>
                      <td className="py-3 px-3 text-right font-semibold">
                        {formatUsdCents(run.totalNetGrantCents)}
                      </td>
                      <td className="py-3 px-3 text-xs text-gray-600">
                        {t(
                          "admin.fiatForwarding.progressSummary",
                          "{{settled}} settled · {{sent}} sent · {{approved}} approved · {{pending}} pending{{failed}}",
                          {
                            settled: run.settledCount,
                            sent: run.sentCount,
                            approved: run.approvedCount,
                            pending: run.pendingCount,
                            failed:
                              run.failedCount > 0
                                ? ` · ${run.failedCount} failed`
                                : "",
                          },
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleOpenRunDetail(run.id)}
                        >
                          {t("admin.fiatForwarding.inspect", "Inspect")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          {selectedRunDetail && (
            <RunDetailPanel
              detail={selectedRunDetail}
              onSelectTransition={(grant, nextStatus) =>
                setTransitionTarget({ grant, nextStatus })
              }
            />
          )}
        </div>
      )}

      {/* Tab 2: Ledger & Balances (GIV-1053) */}
      {activeTab === "ledger" && (
        <LedgerBalancesTab balances={balances} entries={ledgerEntries} />
      )}

      {activeTab === "recoveries" && <RecoveryInvoicesTab />}
      {activeTab === "reconciliation" && <ReconciliationTab />}

      {/* Tab 3: PPA §6.4 Rules */}
      {activeTab === "rules" && (
        <PpaRulesTab
          rules={rules}
          onSave={handleSaveRules}
          saving={savingRules}
        />
      )}

      {transitionTarget && (
        <TransitionGrantModal
          grant={transitionTarget.grant}
          targetStatus={transitionTarget.nextStatus}
          submitting={transitioning}
          onCancel={() => setTransitionTarget(null)}
          onConfirm={handleConfirmTransition}
        />
      )}
    </div>
  );
};

export default AdminFiatForwarding;
