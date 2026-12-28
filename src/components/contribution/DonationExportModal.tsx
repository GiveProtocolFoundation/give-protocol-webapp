import React, { useState, useCallback } from "react";
import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Transaction, TransactionExportOptions } from "@/types/contribution";
import { exportDonationsToCSV } from "@/utils/export";
import { exportEnhancedTransactionsToCSV } from "@/utils/enhancedExport";
import { formatDateForInput } from "@/utils/date";
import { useTranslation } from "@/hooks/useTranslation";

/** Date range and options fields for the export form. */
const ExportFormFields: React.FC<{
  filename: string;
  options: TransactionExportOptions;
  onFilenameChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onStartDateChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onEndDateChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onIncludePersonalInfoChange: (
    _e: React.ChangeEvent<HTMLInputElement>,
  ) => void;
  t: (_key: string, _fallback?: string) => string;
}> = ({
  filename,
  options,
  onFilenameChange,
  onStartDateChange,
  onEndDateChange,
  onIncludePersonalInfoChange,
  t,
}) => (
  <main className="p-6 space-y-4">
    <label className="block text-sm font-medium text-gray-700 mb-1">
      {t("export.filename")}
      <Input
        value={filename}
        onChange={onFilenameChange}
        placeholder="contributions_export"
        className="mt-1"
      />
    </label>

    <div className="block space-y-1 text-sm font-medium text-gray-700">
      <span>{t("export.dateRange")}</span>
      <div className="grid grid-cols-2 gap-4">
        <Input
          type="date"
          value={options.dateRange?.start || ""}
          onChange={onStartDateChange}
          aria-label="Start date"
        />
        <Input
          type="date"
          value={options.dateRange?.end || ""}
          onChange={onEndDateChange}
          aria-label="End date"
        />
      </div>
    </div>

    <label className="flex items-center">
      <input
        type="checkbox"
        id="includePersonalInfo"
        checked={options.includePersonalInfo}
        onChange={onIncludePersonalInfoChange}
        className="h-4 w-4 text-emerald-600 focus:ring-emerald-500 border-gray-300 rounded mr-2"
      />
      <span className="text-sm text-gray-900">
        {t("export.includePersonal")}
      </span>
    </label>

    <p className="text-sm text-gray-500">{t("export.willInclude")}</p>
    <ul className="text-sm text-gray-500 list-disc list-inside mt-1 space-y-1">
      <li>{t("contributions.date")}</li>
      <li>{t("contributions.type")}</li>
      <li>{t("contributions.details")}</li>
      <li>{t("contributions.status")}</li>
      {options.includePersonalInfo && (
        <li>
          {t(
            "export.walletAddresses",
            "Wallet addresses (sender and recipient)",
          )}
        </li>
      )}
      <li>
        {t(
          "export.volunteerDetails",
          "Volunteer contribution details (when applicable)",
        )}
      </li>
      <li>
        {t(
          "export.verificationHashes",
          "Verification hashes (when applicable)",
        )}
      </li>
    </ul>
  </main>
);

interface DonationExportModalProps {
  donations: Transaction[];
  onClose: () => void;
  initialStartDate?: string;
  initialEndDate?: string;
}

/**
 * Resolve default date range for the export modal. Callers that pass explicit
 * filter state (even empty strings) preserve that filter; legacy callers keep
 * the 30-day default window.
 * @param initialStartDate - Optional start date from parent filter
 * @param initialEndDate - Optional end date from parent filter
 * @returns Initial start and end YYYY-MM-DD strings
 */
function buildInitialDateRange(
  initialStartDate?: string,
  initialEndDate?: string,
): { start: string; end: string } {
  if (initialStartDate !== undefined || initialEndDate !== undefined) {
    return {
      start: initialStartDate ?? "",
      end: initialEndDate ?? "",
    };
  }
  return {
    start: formatDateForInput(
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    ),
    end: formatDateForInput(new Date().toISOString()),
  };
}

/**
 * DonationExportModal component renders a modal allowing users to export donation data.
 * @param donations - Array of donation transactions to export.
 * @param onClose - Function called when the modal is closed.
 * @returns JSX.Element representing the export dialog.
 */
export const DonationExportModal: React.FC<DonationExportModalProps> = ({
  donations,
  onClose,
  initialStartDate,
  initialEndDate,
}) => {
  const { t } = useTranslation();
  const [filename, setFilename] = useState(
    `contributions_${new Date().toISOString().split("T")[0]}`,
  );
  const [options, setOptions] = useState<TransactionExportOptions>(() => ({
    includePersonalInfo: true,
    dateRange: buildInitialDateRange(initialStartDate, initialEndDate),
  }));

  /**
   * Handles exporting the donations based on user-selected filename and options.
   * @returns void
   */
  const handleExport = useCallback(() => {
    const startRaw = options.dateRange?.start || "";
    const endRaw = options.dateRange?.end || "";
    const hasDateFilter = Boolean(startRaw || endRaw);
    const startTime = startRaw
      ? new Date(`${startRaw}T00:00:00`).getTime()
      : null;
    const endTime = endRaw
      ? new Date(`${endRaw}T23:59:59.999`).getTime()
      : null;

    const filteredDonations = hasDateFilter
      ? donations.filter((donation) => {
          if (donation.metadata?.undated) return false;
          if (/^\d{4}-\d{2}-\d{2}$/.test(donation.timestamp)) {
            if (startRaw && donation.timestamp < startRaw) return false;
            return !endRaw || donation.timestamp <= endRaw;
          }
          const donationTime = new Date(donation.timestamp).getTime();
          if (startTime !== null && donationTime < startTime) return false;
          return endTime === null || donationTime <= endTime;
        })
      : [...donations];

    // Export the filtered donations with enhanced fields for volunteer transactions
    const hasVolunteerTransactions = filteredDonations.some(
      (d) => d.purpose && d.purpose !== "Donation",
    );

    const includePersonal = options.includePersonalInfo ?? true;

    if (hasVolunteerTransactions) {
      // Use enhanced export for mixed transaction types
      exportEnhancedTransactionsToCSV(
        filteredDonations,
        `${filename}.csv`,
        false,
        includePersonal,
      );
    } else {
      // Use standard export for donation-only exports
      exportDonationsToCSV(
        filteredDonations,
        `${filename}.csv`,
        includePersonal,
      );
    }
    onClose();
  }, [
    donations,
    options.dateRange,
    options.includePersonalInfo,
    filename,
    onClose,
  ]);

  const handleFilenameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setFilename(e.target.value);
    },
    [],
  );

  const handleStartDateChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setOptions({
        ...options,
        dateRange: {
          start: e.target.value,
          end: options.dateRange?.end || "",
        },
      });
    },
    [options],
  );

  const handleEndDateChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setOptions({
        ...options,
        dateRange: {
          start: options.dateRange?.start || "",
          end: e.target.value,
        },
      });
    },
    [options],
  );

  const handleIncludePersonalInfoChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setOptions({
        ...options,
        includePersonalInfo: e.target.checked,
      });
    },
    [options],
  );

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleFormSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      handleExport();
    },
    [handleExport],
  );

  return (
    <section className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <form
        className="bg-white rounded-lg shadow-xl max-w-md w-full divide-y divide-gray-200"
        onSubmit={handleFormSubmit}
      >
        <div className="flex justify-between items-center p-6">
          <h2 className="text-xl font-semibold text-gray-900">
            {t("export.title")}
          </h2>
          <button
            onClick={handleClose}
            className="p-0 text-gray-400 hover:text-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded"
            aria-label="Close"
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ExportFormFields
          filename={filename}
          options={options}
          onFilenameChange={handleFilenameChange}
          onStartDateChange={handleStartDateChange}
          onEndDateChange={handleEndDateChange}
          onIncludePersonalInfoChange={handleIncludePersonalInfoChange}
          t={t}
        />

        <div className="flex justify-end space-x-3 p-6">
          <Button variant="secondary" onClick={handleClose}>
            {t("export.cancel")}
          </Button>
          <Button onClick={handleExport} className="flex items-center">
            <Download className="h-4 w-4 mr-2" />
            {t("export.download")}
          </Button>
        </div>
      </form>
    </section>
  );
};
