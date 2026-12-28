import React from "react";
import { Card } from "@/components/ui/Card";
import { useTranslation } from "@/hooks/useTranslation";
import { formatUsdCents } from "@/services/adminFiatForwardingService";
import type {
  RecoveryInvoice,
  RecoveryInvoiceLine,
} from "@/types/recoveryInvoice";

/** One refunded or disputed gift on an invoice. */
function InvoiceLine({ line }: { line: RecoveryInvoiceLine }) {
  const { t } = useTranslation();
  const labels: Record<RecoveryInvoiceLine["kind"], string> = {
    refund: t("charity.recoveryInvoices.refund", "Refunded gift"),
    dispute: t(
      "charity.recoveryInvoices.dispute",
      "Gift returned after a payment dispute",
    ),
    dispute_fee: t(
      "charity.recoveryInvoices.disputeFee",
      "Payment dispute fee",
    ),
  };
  return (
    <li className="flex justify-between text-sm text-gray-600">
      <span>
        {labels[line.kind]} · {new Date(line.giftDate).toLocaleDateString()}
      </span>
      <span>{formatUsdCents(line.amountCents)}</span>
    </li>
  );
}

/** One invoice with its lines and what to do about it. */
function InvoiceItem({ invoice }: { invoice: RecoveryInvoice }) {
  const { t } = useTranslation();
  const statuses: Record<RecoveryInvoice["status"], string> = {
    issued: t("charity.recoveryInvoices.due", "Due {{date}}", {
      date: new Date(invoice.dueAt).toLocaleDateString(),
    }),
    paid: t("charity.recoveryInvoices.paid", "Paid"),
    void: t("charity.recoveryInvoices.void", "Cancelled, nothing to pay"),
  };
  return (
    <li className="border-t border-gray-100 py-3">
      <div className="flex justify-between font-medium text-gray-900">
        <span>
          {invoice.invoiceNumber} · {statuses[invoice.status]}
        </span>
        <span>{formatUsdCents(invoice.amountCents)}</span>
      </div>
      <ul className="mt-1">
        {invoice.lines.map((line) => (
          <InvoiceLine key={line.holdId} line={line} />
        ))}
      </ul>
      {invoice.status === "issued" && (
        <p className="mt-1 text-sm text-gray-700">
          {t(
            "charity.recoveryInvoices.howToPay",
            "Write to info@giveprotocol.io for payment instructions and quote the invoice number.",
          )}
        </p>
      )}
    </li>
  );
}

interface CharityRecoveryInvoicesCardProps {
  invoices: RecoveryInvoice[];
}

/**
 * Charity-facing list of invoices for refunded or disputed gifts that were
 * already granted to the charity (PPA 9.6). Shows nothing without invoices.
 *
 * @param props - Component props
 * @param props.invoices - The charity's invoices
 * @returns Card, or null when there are no invoices
 */
export const CharityRecoveryInvoicesCard: React.FC<
  CharityRecoveryInvoicesCardProps
> = ({ invoices }) => {
  const { t } = useTranslation();
  if (invoices.length === 0) return null;
  return (
    <Card className="p-6 mb-6">
      <h3 className="text-lg font-semibold text-gray-900">
        {t("charity.recoveryInvoices.title", "Invoices from the Foundation")}
      </h3>
      <p className="text-sm text-gray-500 mb-2">
        {t(
          "charity.recoveryInvoices.desc",
          "For gifts already granted to you that were later refunded or returned after a dispute, less the platform fee (PPA §9.6).",
        )}
      </p>
      <ul>
        {invoices.map((invoice) => (
          <InvoiceItem key={invoice.id} invoice={invoice} />
        ))}
      </ul>
    </Card>
  );
};
