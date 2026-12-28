import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/contexts/ToastContext";
import { useTranslation } from "@/hooks/useTranslation";
import { formatUsdCents } from "@/services/adminFiatForwardingService";
import {
  closeRecoveryInvoice,
  emailRecoveryInvoice,
  issueRecoveryInvoice,
  listCharityRecoveries,
  listRecoveryInvoices,
} from "@/services/recoveryInvoiceService";
import type { CharityRecovery, RecoveryInvoice } from "@/types/recoveryInvoice";

/** What the admin is about to confirm. */
type PendingAction =
  | { kind: "issue"; recovery: CharityRecovery }
  | { kind: "paid" | "void"; invoice: RecoveryInvoice };

const HEADER_CLASS =
  "text-left text-xs font-medium text-gray-500 uppercase bg-gray-50";

/** Returns the date part of a timestamp in the admin's locale. */
function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString();
}

/** Why a charity's debt can or cannot be invoiced yet. */
function RecoveryOutlook({ recovery }: { recovery: CharityRecovery }) {
  const { t } = useTranslation();
  if (!recovery.canInvoice) {
    return (
      <span className="text-emerald-700">
        {t(
          "admin.recoveries.covered",
          "Comes off the next grant ({{waiting}} in gifts waiting)",
          { waiting: formatUsdCents(recovery.waitingGiftsCents) },
        )}
      </span>
    );
  }
  return (
    <span className="text-amber-700">
      {recovery.coveredByGifts
        ? t("admin.recoveries.late", "Not recovered within 60 days")
        : t(
            "admin.recoveries.notCovered",
            "Gifts waiting ({{waiting}}) will not cover it",
            { waiting: formatUsdCents(recovery.waitingGiftsCents) },
          )}
    </span>
  );
}

/** Table row for one charity that owes money. */
function RecoveryRow({
  recovery,
  onAction,
}: {
  recovery: CharityRecovery;
  onAction: (_action: PendingAction) => void;
}) {
  const { t } = useTranslation();
  const handleIssue = useCallback(() => {
    onAction({ kind: "issue", recovery });
  }, [onAction, recovery]);

  return (
    <tr className="border-t border-gray-100">
      <td className="py-2.5 px-3 font-medium text-gray-900">
        {recovery.charityName}
      </td>
      <td className="py-2.5 px-3 text-right font-semibold">
        {formatUsdCents(recovery.invoiceableCents)}
      </td>
      <td className="py-2.5 px-3">{formatDay(recovery.recoverBy)}</td>
      <td className="py-2.5 px-3">
        <RecoveryOutlook recovery={recovery} />
      </td>
      <td className="py-2.5 px-3">
        <Button size="sm" onClick={handleIssue} disabled={!recovery.canInvoice}>
          {t("admin.recoveries.issue", "Issue invoice")}
        </Button>
      </td>
    </tr>
  );
}

/** Status of an invoice, with the detail that goes with it. */
function InvoiceStatus({ invoice }: { invoice: RecoveryInvoice }) {
  const { t } = useTranslation();
  if (invoice.status === "paid") {
    return (
      <span className="text-emerald-700">
        {t("admin.recoveries.paid", "Paid · {{ref}}", {
          ref: invoice.paymentReference,
        })}
      </span>
    );
  }
  if (invoice.status === "void") {
    return (
      <span className="text-gray-500">
        {t("admin.recoveries.void", "Void · {{reason}}", {
          reason: invoice.voidReason,
        })}
      </span>
    );
  }
  if (new Date(invoice.dueAt).getTime() < Date.now()) {
    return (
      <span className="text-red-700">
        {t("admin.recoveries.overdue", "Overdue")}
      </span>
    );
  }
  return (
    <span className="text-amber-700">
      {t("admin.recoveries.open", "Waiting for payment")}
    </span>
  );
}

/** Table row for one invoice. */
function InvoiceRow({
  invoice,
  onAction,
  onEmail,
}: {
  invoice: RecoveryInvoice;
  onAction: (_action: PendingAction) => void;
  onEmail: (_invoice: RecoveryInvoice) => void;
}) {
  const { t } = useTranslation();
  const handlePaid = useCallback(() => {
    onAction({ kind: "paid", invoice });
  }, [invoice, onAction]);
  const handleVoid = useCallback(() => {
    onAction({ kind: "void", invoice });
  }, [invoice, onAction]);
  const handleEmail = useCallback(() => {
    onEmail(invoice);
  }, [invoice, onEmail]);

  return (
    <tr className="border-t border-gray-100">
      <td className="py-2.5 px-3 font-mono">{invoice.invoiceNumber}</td>
      <td className="py-2.5 px-3 font-medium text-gray-900">
        {invoice.charityName}
      </td>
      <td className="py-2.5 px-3 text-right font-semibold">
        {formatUsdCents(invoice.amountCents)}
      </td>
      <td className="py-2.5 px-3">{formatDay(invoice.dueAt)}</td>
      <td className="py-2.5 px-3">
        <InvoiceStatus invoice={invoice} />
      </td>
      <td className="py-2.5 px-3 text-gray-600">
        {invoice.emailedAt === null
          ? t("admin.recoveries.notEmailed", "Not emailed")
          : formatDay(invoice.emailedAt)}
      </td>
      <td className="py-2.5 px-3 space-x-1.5 whitespace-nowrap">
        {invoice.status === "issued" && (
          <Button size="sm" onClick={handlePaid}>
            {t("admin.recoveries.markPaid", "Mark paid")}
          </Button>
        )}
        {invoice.status === "issued" && (
          <Button size="sm" variant="secondary" onClick={handleEmail}>
            {t("admin.recoveries.email", "Email")}
          </Button>
        )}
        {invoice.status === "issued" && (
          <Button size="sm" variant="secondary" onClick={handleVoid}>
            {t("admin.recoveries.voidAction", "Void")}
          </Button>
        )}
      </td>
    </tr>
  );
}

/** Explains what confirming an action does. */
function ActionSummary({ action }: { action: PendingAction }) {
  const { t } = useTranslation();
  if (action.kind === "issue") {
    return (
      <p className="text-sm text-gray-600 mb-4">
        {t(
          "admin.recoveries.issueSummary",
          "Invoice {{charity}} for {{amount}}, due in 30 days. The charity is emailed, and the amount no longer comes off its grants.",
          {
            charity: action.recovery.charityName,
            amount: formatUsdCents(action.recovery.invoiceableCents),
          },
        )}
      </p>
    );
  }
  const values = {
    number: action.invoice.invoiceNumber,
    amount: formatUsdCents(action.invoice.amountCents),
  };
  return (
    <p className="text-sm text-gray-600 mb-4">
      {action.kind === "paid"
        ? t(
            "admin.recoveries.paidSummary",
            "Record that {{number}} ({{amount}}) was paid in full.",
            values,
          )
        : t(
            "admin.recoveries.voidSummary",
            "Void {{number}}. The {{amount}} is owed again and comes off the next grant unless you invoice it again. The charity is not emailed.",
            values,
          )}
    </p>
  );
}

interface ActionDialogProps {
  action: PendingAction;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (_detail: string) => void;
}

/** Form that takes an action's reference or reason and confirms it. */
function ActionForm({
  action,
  submitting,
  onCancel,
  onConfirm,
}: ActionDialogProps) {
  const { t } = useTranslation();
  const [detail, setDetail] = useState("");
  const needsDetail = action.kind !== "issue";

  const handleDetail = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setDetail(event.target.value);
    },
    [],
  );
  const handleSubmit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      onConfirm(detail.trim());
    },
    [detail, onConfirm],
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {needsDetail && (
        <label className="block text-sm font-medium text-gray-700">
          {action.kind === "paid"
            ? t("admin.recoveries.paymentReference", "Payment reference")
            : t("admin.recoveries.voidReason", "Reason")}
          <Input value={detail} onChange={handleDetail} required />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={submitting}
        >
          {t("common.cancel", "Cancel")}
        </Button>
        <Button
          type="submit"
          disabled={submitting || (needsDetail && detail.trim() === "")}
        >
          {t("admin.recoveries.confirm", "Confirm")}
        </Button>
      </div>
    </form>
  );
}

/** Dialog that confirms an action and takes its reference or reason. */
function ActionDialog({
  action,
  submitting,
  onCancel,
  onConfirm,
}: ActionDialogProps) {
  const { t } = useTranslation();
  const titles: Record<PendingAction["kind"], string> = {
    issue: t("admin.recoveries.issue", "Issue invoice"),
    paid: t("admin.recoveries.markPaid", "Mark paid"),
    void: t("admin.recoveries.voidAction", "Void"),
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-action-title"
    >
      <Card className="w-full max-w-md p-6 bg-white">
        <h3
          id="recovery-action-title"
          className="text-lg font-semibold text-gray-900 mb-2"
        >
          {titles[action.kind]}
        </h3>
        <ActionSummary action={action} />
        <ActionForm
          action={action}
          submitting={submitting}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </Card>
    </div>
  );
}

/** Table of charities that owe money and have not been invoiced for it. */
function RecoveriesTable({
  recoveries,
  onAction,
}: {
  recoveries: CharityRecovery[];
  onAction: (_action: PendingAction) => void;
}) {
  const { t } = useTranslation();
  if (recoveries.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        {t("admin.recoveries.none", "No charity owes anything.")}
      </p>
    );
  }
  return (
    <table className="min-w-full text-sm">
      <thead className={HEADER_CLASS}>
        <tr>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.charity", "Charity")}
          </th>
          <th scope="col" className="py-2.5 px-3 text-right">
            {t("admin.recoveries.owed", "Owed")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.recoveries.recoverBy", "60 days end")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.recoveries.outlook", "Outlook")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.actions", "Actions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {recoveries.map((recovery) => (
          <RecoveryRow
            key={recovery.charityId}
            recovery={recovery}
            onAction={onAction}
          />
        ))}
      </tbody>
    </table>
  );
}

/** Table of issued, paid and void invoices. */
function InvoicesTable({
  invoices,
  onAction,
  onEmail,
}: {
  invoices: RecoveryInvoice[];
  onAction: (_action: PendingAction) => void;
  onEmail: (_invoice: RecoveryInvoice) => void;
}) {
  const { t } = useTranslation();
  if (invoices.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        {t("admin.recoveries.noInvoices", "No invoices issued yet.")}
      </p>
    );
  }
  return (
    <table className="min-w-full text-sm">
      <thead className={HEADER_CLASS}>
        <tr>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.recoveries.number", "Invoice")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.charity", "Charity")}
          </th>
          <th scope="col" className="py-2.5 px-3 text-right">
            {t("admin.fiatForwarding.amount", "Amount")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.recoveries.due", "Due")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.status", "Status")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.recoveries.emailed", "Emailed")}
          </th>
          <th scope="col" className="py-2.5 px-3">
            {t("admin.fiatForwarding.actions", "Actions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {invoices.map((invoice) => (
          <InvoiceRow
            key={invoice.id}
            invoice={invoice}
            onAction={onAction}
            onEmail={onEmail}
          />
        ))}
      </tbody>
    </table>
  );
}

/**
 * Admin tab for money charities owe after a refund or lost dispute of a gift
 * already granted to them, and the invoices for it (PPA 9.6).
 *
 * @returns Tab content
 */
export const RecoveryInvoicesTab: React.FC = () => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const [recoveries, setRecoveries] = useState<CharityRecovery[]>([]);
  const [invoices, setInvoices] = useState<RecoveryInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<PendingAction | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const [owed, issued] = await Promise.all([
        listCharityRecoveries(),
        listRecoveryInvoices(),
      ]);
      setRecoveries(owed);
      setInvoices(issued);
      setLoading(false);
    } catch (error) {
      showToastRef.current(
        "error",
        error instanceof Error ? error.message : String(error),
      );
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendEmail = useCallback(
    async (invoiceId: string) => {
      const sent = await emailRecoveryInvoice(invoiceId);
      if (sent) {
        showToast(
          "success",
          t("admin.recoveries.emailSent", "Invoice emailed to the charity"),
        );
      } else {
        showToast(
          "error",
          t(
            "admin.recoveries.emailFailed",
            "The invoice is in the charity's portal, but it could not be emailed",
          ),
        );
      }
    },
    [showToast, t],
  );

  const handleEmail = useCallback(
    async (invoice: RecoveryInvoice) => {
      await sendEmail(invoice.id);
      await load();
    },
    [load, sendEmail],
  );

  const handleCancel = useCallback(() => {
    setAction(null);
  }, []);

  const handleConfirm = useCallback(
    async (detail: string) => {
      if (action === null) return;
      setSubmitting(true);
      try {
        if (action.kind === "issue") {
          await sendEmail(
            await issueRecoveryInvoice(action.recovery.charityId),
          );
        } else {
          await closeRecoveryInvoice(action.invoice.id, action.kind, detail);
        }
        setAction(null);
        await load();
      } catch (error) {
        showToast(
          "error",
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        setSubmitting(false);
      }
    },
    [action, load, sendEmail, showToast],
  );

  if (loading) {
    return (
      <p className="text-sm text-gray-500">
        {t("admin.recoveries.loading", "Loading...")}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="p-6 overflow-x-auto">
        <h2 className="text-lg font-semibold text-gray-900 mb-1">
          {t("admin.recoveries.owedTitle", "Owed by charities")}
        </h2>
        <p className="text-xs text-gray-500 mb-4">
          {t(
            "admin.recoveries.owedDesc",
            "Refunds and lost disputes of gifts already granted, less the platform fee. They come off later grants. Invoice a charity when those will not cover the amount within 60 days (PPA §9.6).",
          )}
        </p>
        <RecoveriesTable recoveries={recoveries} onAction={setAction} />
      </Card>

      <Card className="p-6 overflow-x-auto">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          {t("admin.recoveries.invoicesTitle", "Invoices")}
        </h2>
        <InvoicesTable
          invoices={invoices}
          onAction={setAction}
          onEmail={handleEmail}
        />
      </Card>

      {action !== null && (
        <ActionDialog
          action={action}
          submitting={submitting}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      )}
    </div>
  );
};
