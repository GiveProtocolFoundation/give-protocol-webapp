import React from "react";
import { Card } from "@/components/ui/Card";
import { formatUsdCents } from "@/services/adminFiatForwardingService";
import { useTranslation } from "@/hooks/useTranslation";
import type {
  CharityFiatForwardingGrant,
  FiatDisbursementStatus,
} from "@/types/adminFiatForwarding";
import { Building2, Clock } from "lucide-react";

const STATUS_BADGE_CLASSES: Record<FiatDisbursementStatus, string> = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-blue-100 text-blue-800",
  sent: "bg-indigo-100 text-indigo-800",
  settled: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
};

const STATUS_LABELS: Record<FiatDisbursementStatus, string> = {
  pending: "Pending review",
  approved: "Approved",
  sent: "Sent (in transit)",
  settled: "Settled",
  failed: "Failed",
};

interface CharityFiatDisbursementsCardProps {
  grants: CharityFiatForwardingGrant[];
  loading?: boolean;
}

/** Status pill for a charity-facing monthly fiat forwarding grant. */
function GrantStatusBadge({ status }: { status: FiatDisbursementStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASSES[status] ?? STATUS_BADGE_CLASSES.pending}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

/** Single row in the charity-facing monthly fiat disbursements table. */
function GrantRow({ grant }: { grant: CharityFiatForwardingGrant }) {
  const { t } = useTranslation();
  const methodLabel = grant.paymentMethod
    ? grant.paymentMethod.toUpperCase()
    : "Pending";
  const lastUpdated =
    grant.settledAt ||
    grant.sentAt ||
    grant.approvedAt ||
    grant.failedAt ||
    grant.updatedAt;

  return (
    <tr className="border-t border-gray-100 hover:bg-gray-50">
      <td className="py-3 px-4 font-medium text-gray-900">
        {grant.periodLabel}
      </td>
      <td className="py-3 px-4 text-right text-gray-700">
        {formatUsdCents(grant.clearedContributionsCents)}
      </td>
      <td className="py-3 px-4 text-right text-gray-500">
        {formatUsdCents(grant.feesCents)}
      </td>
      <td className="py-3 px-4 text-right text-gray-500">
        {formatUsdCents(grant.disputeHoldsCents)}
      </td>
      <td className="py-3 px-4 text-right font-semibold text-gray-900">
        {formatUsdCents(grant.netGrantCents)}
      </td>
      <td className="py-3 px-4">
        <GrantStatusBadge status={grant.status} />
      </td>
      <td className="py-3 px-4 text-sm text-gray-600">
        <div>{methodLabel}</div>
        {grant.paymentReference && (
          <div className="text-xs text-gray-500 font-mono">
            {t("charity.fiatDisbursements.reference", "Ref: {{ref}}", {
              ref: grant.paymentReference,
            })}
          </div>
        )}
        {grant.failureReason && (
          <div className="text-xs text-red-600">{grant.failureReason}</div>
        )}
      </td>
      <td className="py-3 px-4 text-sm text-gray-500">
        {new Date(lastUpdated).toLocaleDateString()}
      </td>
    </tr>
  );
}

/**
 * Charity-facing panel displaying monthly USD fiat-forwarding grant batches
 * and their current disbursement status (pending -> approved -> sent -> settled/failed).
 *
 * @param props - Component props containing grants list and loading flag
 * @returns Card element displaying monthly fiat grant disbursement status
 */
export const CharityFiatDisbursementsCard: React.FC<
  CharityFiatDisbursementsCardProps
> = ({ grants, loading = false }) => {
  const { t } = useTranslation();

  return (
    <Card className="p-6" data-testid="charity-fiat-disbursements-card">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h3 className="text-lg font-semibold text-gray-900">
            {t(
              "charity.fiatDisbursements.title",
              "Monthly Fiat Grant Disbursements",
            )}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 text-xs text-gray-500">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          {t(
            "charity.fiatDisbursements.ppaNote",
            "PPA §6.4: USD only · $10 minimum · 14-day clearing · typical 15–45 days",
          )}
        </span>
      </div>

      {loading && (
        <p className="text-sm text-gray-500 py-4">
          {t(
            "charity.fiatDisbursements.loading",
            "Loading monthly fiat disbursement status...",
          )}
        </p>
      )}

      {!loading && grants.length === 0 && (
        <p className="text-sm text-gray-500 py-4">
          {t(
            "charity.fiatDisbursements.empty",
            "No monthly fiat forwarding grants recorded yet. Cleared USD donations meeting the $10 minimum are forwarded in monthly ACH/wire batches.",
          )}
        </p>
      )}

      {!loading && grants.length > 0 && (
        <table className="min-w-full text-sm overflow-x-auto">
          <thead>
            <tr className="text-left text-xs font-medium text-gray-500 uppercase tracking-wider bg-gray-50">
              <th scope="col" className="py-2.5 px-4">
                {t("charity.fiatDisbursements.period", "Period")}
              </th>
              <th scope="col" className="py-2.5 px-4 text-right">
                {t("charity.fiatDisbursements.cleared", "Cleared")}
              </th>
              <th scope="col" className="py-2.5 px-4 text-right">
                {t("charity.fiatDisbursements.fees", "Fees")}
              </th>
              <th scope="col" className="py-2.5 px-4 text-right">
                {t("charity.fiatDisbursements.recovered", "Refunds & Disputes")}
              </th>
              <th scope="col" className="py-2.5 px-4 text-right">
                {t("charity.fiatDisbursements.netGrant", "Net Grant")}
              </th>
              <th scope="col" className="py-2.5 px-4">
                {t("charity.fiatDisbursements.status", "Status")}
              </th>
              <th scope="col" className="py-2.5 px-4">
                {t(
                  "charity.fiatDisbursements.methodReference",
                  "Method & Reference",
                )}
              </th>
              <th scope="col" className="py-2.5 px-4">
                {t("charity.fiatDisbursements.updated", "Updated")}
              </th>
            </tr>
          </thead>
          <tbody>
            {grants.map((grant) => (
              <GrantRow key={grant.id} grant={grant} />
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
};
