import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/contexts/ToastContext";
import { useTranslation } from "@/hooks/useTranslation";
import { formatUsdCents } from "@/services/adminFiatForwardingService";
import {
  getReconciliation,
  parseDollars,
  recordDeposit,
  voidDeposit,
} from "@/services/reconciliationService";
import type {
  DepositInput,
  Reconciliation,
  ReconciliationBatch,
  ReconciliationCharity,
  ReconciliationCode,
  ReconciliationDifference,
} from "@/types/reconciliation";

const HEADER_CLASS =
  "text-left text-xs font-medium text-gray-500 uppercase bg-gray-50";
const CELL_CLASS = "py-2.5 px-3";
const NUMBER_CLASS = "py-2.5 px-3 text-right";

/** Returns the current month in UTC, such as "2027-01". */
function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

/** Returns the message of anything thrown. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What each kind of difference means, in words. */
function useDifferenceTexts(): Record<ReconciliationCode, string> {
  const { t } = useTranslation();
  return {
    gift_missing: t(
      "admin.reconciliation.giftMissing",
      "Helcim charged a card, but no gift is recorded",
    ),
    gift_amount: t(
      "admin.reconciliation.giftAmount",
      "The gift is recorded with another amount than Helcim charged",
    ),
    payment_missing: t(
      "admin.reconciliation.paymentMissing",
      "A gift is recorded, but Helcim lists no payment for it",
    ),
    refund_missing: t(
      "admin.reconciliation.refundMissing",
      "Helcim made a refund that is not recorded",
    ),
    refund_amount: t(
      "admin.reconciliation.refundAmount",
      "The refund is recorded with another amount than Helcim refunded",
    ),
    refund_not_at_processor: t(
      "admin.reconciliation.refundNotAtProcessor",
      "A refund is recorded, but Helcim lists none",
    ),
    unknown_transaction: t(
      "admin.reconciliation.unknownTransaction",
      "Helcim lists a kind of transaction we do not know",
    ),
    deposit_missing: t(
      "admin.reconciliation.depositMissing",
      "No bank deposit is entered for this batch",
    ),
    deposit_amount: t(
      "admin.reconciliation.depositAmount",
      "The deposit's sales differ from the payments in the batch",
    ),
    deposit_unknown: t(
      "admin.reconciliation.depositUnknown",
      "A deposit is entered for a batch that Helcim does not list",
    ),
    grant_gifts: t(
      "admin.reconciliation.grantGifts",
      "The grant's total differs from the gifts in it",
    ),
    grant_net: t(
      "admin.reconciliation.grantNet",
      "The grant's net amount is not its gifts less fees and holds",
    ),
    grant_ledger: t(
      "admin.reconciliation.grantLedger",
      "The ledger does not show the grant's amount",
    ),
    ledger_grant_unknown: t(
      "admin.reconciliation.ledgerGrantUnknown",
      "The ledger shows a grant that no monthly run made",
    ),
    ledger_gift: t(
      "admin.reconciliation.ledgerGift",
      "The ledger does not show the amount of a granted gift",
    ),
  };
}

/** Says how far Helcim's list has been read, and whether that failed. */
function SyncNote({ data }: { data: Reconciliation }) {
  const { t } = useTranslation();
  return (
    <div className="text-xs text-gray-500">
      <p>
        {t(
          "admin.reconciliation.covered",
          "Helcim's list is read once a day. Compared from {{from}} to {{until}}.",
          {
            from: new Date(data.coveredFrom).toLocaleString(),
            until: new Date(data.coveredUntil).toLocaleString(),
          },
        )}
      </p>
      {data.lastError !== null && (
        <p role="alert" className="text-red-700">
          {t(
            "admin.reconciliation.syncFailed",
            "The last reading failed: {{reason}}",
            { reason: data.lastError },
          )}
        </p>
      )}
    </div>
  );
}

/** Lists what does not agree, or says that everything does. */
function DifferencesTable({
  differences,
}: {
  differences: ReconciliationDifference[];
}) {
  const { t } = useTranslation();
  const texts = useDifferenceTexts();
  if (differences.length === 0) {
    return (
      <p className="text-sm text-emerald-700">
        {t(
          "admin.reconciliation.noDifferences",
          "No differences in what has been compared.",
        )}
      </p>
    );
  }
  return (
    <table className="min-w-full text-sm">
      <thead className={HEADER_CLASS}>
        <tr>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.reconciliation.date", "Date")}
          </th>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.reconciliation.difference", "Difference")}
          </th>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.fiatForwarding.reference", "Reference")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.expected", "Expected")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.found", "Found")}
          </th>
        </tr>
      </thead>
      <tbody>
        {differences.map((difference) => (
          <tr
            key={`${difference.code}-${difference.reference}`}
            className="border-t border-gray-100"
          >
            <td className={CELL_CLASS}>
              {new Date(difference.occurredAt).toLocaleDateString()}
            </td>
            <td className={`${CELL_CLASS} text-red-700`}>
              {texts[difference.code]}
            </td>
            <td className={`${CELL_CLASS} font-mono`}>
              {difference.reference}
            </td>
            <td className={NUMBER_CLASS}>
              {difference.expectedCents === null
                ? "—"
                : formatUsdCents(difference.expectedCents)}
            </td>
            <td className={NUMBER_CLASS}>
              {difference.foundCents === null
                ? "—"
                : formatUsdCents(difference.foundCents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Table row for one batch and its bank deposit. */
function BatchRow({
  batch,
  onEnter,
  onVoid,
}: {
  batch: ReconciliationBatch;
  onEnter: (_batchId: string) => void;
  onVoid: (_depositId: string) => void;
}) {
  const { t } = useTranslation();
  const { deposit } = batch;
  const handleClick = useCallback(() => {
    if (deposit === null) {
      onEnter(batch.batchId);
    } else {
      onVoid(deposit.id);
    }
  }, [batch.batchId, deposit, onEnter, onVoid]);

  return (
    <tr className="border-t border-gray-100">
      <td className={`${CELL_CLASS} font-mono`}>{batch.batchId}</td>
      <td className={CELL_CLASS}>
        {new Date(batch.lastAt).toLocaleDateString()}
      </td>
      <td className={NUMBER_CLASS}>{batch.transactionCount}</td>
      <td className={NUMBER_CLASS}>{formatUsdCents(batch.grossCents)}</td>
      <td className={NUMBER_CLASS}>
        {deposit === null ? "—" : formatUsdCents(deposit.feeCents)}
      </td>
      <td className={NUMBER_CLASS}>
        {deposit === null ? "—" : formatUsdCents(deposit.netCents)}
      </td>
      <td className={CELL_CLASS}>
        {deposit === null
          ? t("admin.reconciliation.notEntered", "Not entered")
          : `${deposit.depositedOn} · ${deposit.bankReference}`}
      </td>
      <td className={CELL_CLASS}>
        <Button size="sm" variant="secondary" onClick={handleClick}>
          {deposit === null
            ? t("admin.reconciliation.enter", "Enter deposit")
            : t("admin.reconciliation.void", "Void deposit")}
        </Button>
      </td>
    </tr>
  );
}

/** Table of the month's batches. */
function BatchesTable({
  batches,
  onEnter,
  onVoid,
}: {
  batches: ReconciliationBatch[];
  onEnter: (_batchId: string) => void;
  onVoid: (_depositId: string) => void;
}) {
  const { t } = useTranslation();
  if (batches.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        {t("admin.reconciliation.noBatches", "No card payments this month.")}
      </p>
    );
  }
  return (
    <table className="min-w-full text-sm">
      <thead className={HEADER_CLASS}>
        <tr>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.reconciliation.batch", "Batch")}
          </th>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.reconciliation.date", "Date")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.count", "Transactions")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.sales", "Payments less refunds")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.helcimFees", "Helcim's fees")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.net", "Deposited")}
          </th>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.reconciliation.deposit", "Bank deposit")}
          </th>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.fiatForwarding.actions", "Actions")}
          </th>
        </tr>
      </thead>
      <tbody>
        {batches.map((batch) => (
          <BatchRow
            key={batch.batchId}
            batch={batch}
            onEnter={onEnter}
            onVoid={onVoid}
          />
        ))}
      </tbody>
    </table>
  );
}

/** Table of what each charity received and was granted. */
function CharitiesTable({ charities }: { charities: ReconciliationCharity[] }) {
  const { t } = useTranslation();
  if (charities.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        {t(
          "admin.reconciliation.noCharities",
          "No charity received or was granted money this month.",
        )}
      </p>
    );
  }
  return (
    <table className="min-w-full text-sm">
      <thead className={HEADER_CLASS}>
        <tr>
          <th scope="col" className={CELL_CLASS}>
            {t("admin.fiatForwarding.charity", "Charity")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.received", "Gifts")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.refunded", "Refunds")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.disputed", "Disputes and their fees")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.reconciliation.fees", "Fees taken from grants")}
          </th>
          <th scope="col" className={NUMBER_CLASS}>
            {t("admin.fiatForwarding.granted", "Granted")}
          </th>
        </tr>
      </thead>
      <tbody>
        {charities.map((charity) => (
          <tr key={charity.charityId} className="border-t border-gray-100">
            <td className={`${CELL_CLASS} font-medium text-gray-900`}>
              {charity.charityName}
            </td>
            <td className={NUMBER_CLASS}>
              {formatUsdCents(charity.receivedCents)}
            </td>
            <td className={NUMBER_CLASS}>
              {formatUsdCents(charity.refundedCents)}
            </td>
            <td className={NUMBER_CLASS}>
              {formatUsdCents(charity.disputedCents)}
            </td>
            <td className={NUMBER_CLASS}>
              {formatUsdCents(charity.feesCents)}
            </td>
            <td className={NUMBER_CLASS}>
              {formatUsdCents(charity.grantedCents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Form that takes a deposit from Helcim's Bank Deposits page. */
function DepositForm({
  batchId,
  onCancel,
  onSave,
}: {
  batchId: string;
  onCancel: () => void;
  onSave: (_deposit: DepositInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState({
    depositedOn: "",
    sales: "",
    fees: "",
    bankReference: "",
  });
  const [isSaving, setIsSaving] = useState(false);
  const grossCents = parseDollars(values.sales);
  const feeCents = parseDollars(values.fees);

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const { name, value } = event.target;
      setValues((current) => ({ ...current, [name]: value }));
    },
    [],
  );
  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (grossCents === null || feeCents === null) return;
      setIsSaving(true);
      await onSave({
        batchId,
        depositedOn: values.depositedOn,
        grossCents,
        feeCents,
        bankReference: values.bankReference.trim(),
      });
      setIsSaving(false);
    },
    [batchId, feeCents, grossCents, onSave, values],
  );
  const isComplete =
    values.depositedOn !== "" &&
    values.bankReference.trim() !== "" &&
    grossCents !== null &&
    feeCents !== null &&
    feeCents >= 0;

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-4 rounded-lg border border-gray-200 p-4 space-y-4"
    >
      <h3 className="font-semibold text-gray-900">
        {t("admin.reconciliation.formTitle", "Deposit of batch {{batch}}", {
          batch: batchId,
        })}
      </h3>
      <p className="text-xs text-gray-500">
        {t(
          "admin.reconciliation.formHelp",
          "Copy the sales and fees from Helcim's Bank Deposits page, and the date and reference from the bank statement. Check there that the amount arrived.",
        )}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-gray-700">
          {t("admin.reconciliation.depositedOn", "Date at the bank")}
          <Input
            type="date"
            name="depositedOn"
            value={values.depositedOn}
            onChange={handleChange}
            required
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          {t("admin.reconciliation.bankReference", "Bank reference")}
          <Input
            name="bankReference"
            value={values.bankReference}
            onChange={handleChange}
            required
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          {t("admin.reconciliation.salesInput", "Sales (USD)")}
          <Input
            name="sales"
            inputMode="decimal"
            value={values.sales}
            onChange={handleChange}
            required
          />
        </label>
        <label className="text-sm font-medium text-gray-700">
          {t("admin.reconciliation.feesInput", "Fees (USD)")}
          <Input
            name="fees"
            inputMode="decimal"
            value={values.fees}
            onChange={handleChange}
            required
          />
        </label>
      </div>
      {grossCents !== null && feeCents !== null && (
        <p className="text-sm text-gray-700">
          {t(
            "admin.reconciliation.netCheck",
            "The bank statement should show {{amount}}.",
            { amount: formatUsdCents(grossCents - feeCents) },
          )}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={isSaving}
        >
          {t("common.cancel", "Cancel")}
        </Button>
        <Button type="submit" disabled={isSaving || !isComplete}>
          {t("admin.reconciliation.save", "Save deposit")}
        </Button>
      </div>
    </form>
  );
}

/** Reads a month, and again after a change. */
function useReconciliation(month: string) {
  const [data, setData] = useState<Reconciliation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (isCurrent: () => boolean) => {
      try {
        const result = await getReconciliation(month);
        if (!isCurrent()) return;
        setData(result);
        setError(null);
      } catch (cause) {
        if (isCurrent()) setError(messageOf(cause));
      }
    },
    [month],
  );

  useEffect(() => {
    let isCurrent = true;
    // A figure of another month must not stand under this one.
    setData(null);
    setError(null);
    load(() => isCurrent);
    return () => {
      isCurrent = false;
    };
  }, [load]);

  const reload = useCallback(() => load(() => true), [load]);
  return { data, error, reload };
}

/**
 * Admin tab that compares Helcim's payments, our records, the bank deposits and
 * the grants of a month (MVP-OPS-04).
 *
 * @returns Tab content
 */
export const ReconciliationTab: React.FC = () => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [month, setMonth] = useState(currentMonth);
  const [batchId, setBatchId] = useState<string | null>(null);
  const { data, error, reload } = useReconciliation(month);

  const handleMonth = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      if (event.target.value === "") return;
      setMonth(event.target.value);
      setBatchId(null);
    },
    [],
  );
  const handleCancel = useCallback(() => {
    setBatchId(null);
  }, []);
  const handleSave = useCallback(
    async (deposit: DepositInput) => {
      try {
        await recordDeposit(deposit);
        setBatchId(null);
        await reload();
      } catch (cause) {
        showToast("error", messageOf(cause));
      }
    },
    [reload, showToast],
  );
  const handleVoid = useCallback(
    async (depositId: string) => {
      try {
        await voidDeposit(depositId);
        await reload();
      } catch (cause) {
        showToast("error", messageOf(cause));
      }
    },
    [reload, showToast],
  );

  return (
    <div className="space-y-6">
      <Card className="p-6 space-y-4 overflow-x-auto">
        <label className="block max-w-xs text-sm font-medium text-gray-700">
          {t("admin.reconciliation.month", "Month (UTC)")}
          <Input type="month" value={month} onChange={handleMonth} />
        </label>
        {error !== null && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {data === null && error === null && (
          <p className="text-sm text-gray-500">
            {t("admin.recoveries.loading", "Loading...")}
          </p>
        )}
        {data !== null && (
          <>
            <p className="text-sm text-gray-700">
              {t(
                "admin.reconciliation.totals",
                "Helcim charged {{charged}} and refunded {{refunded}}.",
                {
                  charged: formatUsdCents(data.chargedCents),
                  refunded: formatUsdCents(data.refundedCents),
                },
              )}
            </p>
            <DifferencesTable differences={data.differences} />
            <SyncNote data={data} />
          </>
        )}
      </Card>
      {data !== null && (
        <>
          <Card className="p-6 overflow-x-auto">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              {t("admin.reconciliation.batchesTitle", "Bank deposits")}
            </h2>
            <p className="text-xs text-gray-500 mb-4">
              {t(
                "admin.reconciliation.batchMonth",
                "The bank receives a batch in one deposit, so a batch counts in full in the month of its last payment. Its total can include payments of the month before.",
              )}
            </p>
            <BatchesTable
              batches={data.batches}
              onEnter={setBatchId}
              onVoid={handleVoid}
            />
            {batchId !== null && (
              <DepositForm
                key={batchId}
                batchId={batchId}
                onCancel={handleCancel}
                onSave={handleSave}
              />
            )}
          </Card>
          <Card className="p-6 overflow-x-auto">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              {t("admin.reconciliation.charitiesTitle", "By charity")}
            </h2>
            <CharitiesTable charities={data.charities} />
          </Card>
        </>
      )}
    </div>
  );
};
