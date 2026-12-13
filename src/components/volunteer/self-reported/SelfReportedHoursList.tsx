import React, { useCallback, useMemo, useState } from "react";
import { ValidationStatusBadge } from "./ValidationStatusBadge";
import {
  SelfReportedHoursDisplay,
  ValidationStatus,
  ACTIVITY_TYPE_LABELS,
  REJECTION_REASON_LABELS,
  ActivityType,
  SelfReportedHoursFilters,
} from "@/types/selfReportedHours";
import { formatDate } from "@/utils/date";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import {
  ClipboardList,
  Search,
  MapPin,
  Eye,
  Edit2,
  Trash2,
  XCircle,
  RotateCcw,
} from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";

interface StatusOption {
  value: ValidationStatus | "";
  label: string;
}

/** Unified toolbar with status pills, search, activity type, and date range filters. */
const HoursFilterPanel: React.FC<{
  filters: SelfReportedHoursFilters;
  searchQuery: string;
  onSearchChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onStatusSelect: (_status: ValidationStatus | undefined) => void;
  onActivityTypeChange: (_e: React.ChangeEvent<HTMLSelectElement>) => void;
  onDateFromChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onDateToChange: (_e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearFilters: () => void;
  hasActiveFilters: boolean;
}> = ({
  filters,
  searchQuery,
  onSearchChange,
  onStatusSelect,
  onActivityTypeChange,
  onDateFromChange,
  onDateToChange,
  onClearFilters,
  hasActiveFilters,
}) => {
  const { t } = useTranslation();

  const statusOptions: StatusOption[] = [
    { value: "", label: t("volunteer.allStatuses", "All") },
    {
      value: ValidationStatus.VALIDATED,
      label: t("status.completed", "Validated"),
    },
    {
      value: ValidationStatus.PENDING,
      label: t("status.pending", "Pending"),
    },
    {
      value: ValidationStatus.UNVALIDATED,
      label: t("volunteer.unvalidatedHours", "Unvalidated"),
    },
    {
      value: ValidationStatus.REJECTED,
      label: t("volunteer.rejectedLabel", "Rejected"),
    },
    {
      value: ValidationStatus.EXPIRED,
      label: t("admin.validation.expired", "Expired"),
    },
  ];

  return (
    <div className="mb-4 pt-3 border-t border-gray-200 dark:border-gray-800 space-y-3">
      {/* Row 1: Status Filter Pills + Clear */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
          role="group"
          aria-label={t("volunteer.statusFilter", "Status")}
        >
          {statusOptions.map((option) => {
            const isActive = (filters.status || "") === option.value;
            return (
              <button
                key={option.value || "all"}
                type="button"
                onClick={() =>
                  onStatusSelect(
                    option.value
                      ? (option.value as ValidationStatus)
                      : undefined,
                  )
                }
                aria-pressed={isActive}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-gray-100"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 underline"
          >
            {t("volunteer.clearFilters", "Clear filters")}
          </button>
        )}
      </div>

      {/* Row 2: Search, Activity Type, and From / To Date Range */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search
            className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="hours-search"
            type="search"
            value={searchQuery}
            onChange={onSearchChange}
            aria-label={t(
              "volunteer.searchOrganization",
              "Search organization or activity",
            )}
            placeholder={t(
              "volunteer.searchPlaceholder",
              "Search organization...",
            )}
            className="w-full h-9 pl-8 pr-3 border border-gray-200 dark:border-gray-700 rounded-md text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
          />
        </div>

        <select
          id="activity-filter"
          aria-label={t("volunteer.activityTypeFilter", "Activity Type")}
          value={filters.activityType || ""}
          onChange={onActivityTypeChange}
          className="h-9 border border-gray-200 dark:border-gray-700 rounded-md px-2.5 text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
        >
          <option value="">
            {t("volunteer.allActivityTypes", "All Types")}
          </option>
          {Object.entries(ACTIVITY_TYPE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <input
            id="date-from"
            type="date"
            aria-label={t("volunteer.filterFrom", "From")}
            title={t("volunteer.filterFrom", "From")}
            value={filters.dateFrom || ""}
            onChange={onDateFromChange}
            className="h-9 border border-gray-200 dark:border-gray-700 rounded-md px-2.5 text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
          />
          <span className="text-xs text-gray-400" aria-hidden="true">
            –
          </span>
          <input
            id="date-to"
            type="date"
            aria-label={t("volunteer.filterTo", "To")}
            title={t("volunteer.filterTo", "To")}
            value={filters.dateTo || ""}
            onChange={onDateToChange}
            className="h-9 border border-gray-200 dark:border-gray-700 rounded-md px-2.5 text-xs bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
          />
        </div>
      </div>
    </div>
  );
};

/** Organization, activity description, and adjustment/rejection notes cell. */
const LedgerOrgCell: React.FC<{
  record: SelfReportedHoursDisplay;
  activityTypeLabel: string;
  hasAdjustedHours: boolean;
  rejectionReasonLabel?: string;
}> = ({
  record,
  activityTypeLabel,
  hasAdjustedHours,
  rejectionReasonLabel,
}) => {
  const { t } = useTranslation();

  return (
    <td className="py-3.5 px-4 max-w-md">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-sm text-gray-900 dark:text-gray-100">
          {record.organizationDisplayName}
        </span>
        {record.isVerifiedOrganization && (
          <span className="text-xs bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded font-medium">
            {t("volunteer.verifiedBadge", "Verified")}
          </span>
        )}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">
        <span className="font-medium text-gray-700 dark:text-gray-300">
          {activityTypeLabel}
        </span>
        {record.description ? ` — ${record.description}` : ""}
      </p>

      {hasAdjustedHours && record.adjustmentNote && (
        <div className="mt-1.5 px-2 py-1 bg-amber-50 dark:bg-amber-900/30 border border-amber-200/70 dark:border-amber-800 rounded text-xs text-amber-800 dark:text-amber-300">
          <span className="font-medium">
            {t("volunteer.adjustmentNote", "Adjustment note")}:
          </span>{" "}
          {record.adjustmentNote}
        </div>
      )}

      {record.validationStatus === ValidationStatus.REJECTED &&
        (rejectionReasonLabel || record.rejectionNotes) && (
          <div className="mt-1.5 px-2 py-1 bg-red-50 dark:bg-red-900/30 border border-red-200/70 dark:border-red-800 rounded text-xs text-red-700 dark:text-red-300">
            <span className="font-medium">
              {t("volunteer.rejectionReason", "Rejection reason")}:
            </span>{" "}
            {[rejectionReasonLabel, record.rejectionNotes]
              .filter(Boolean)
              .join(" — ")}
          </div>
        )}
    </td>
  );
};

/** Horizontal row of action buttons for a single volunteer hours ledger row. */
const LedgerActionsCell: React.FC<{
  canCancelPending: boolean;
  canResubmitRejected: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCancel: () => void;
  onResubmit: () => void;
}> = ({
  canCancelPending,
  canResubmitRejected,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onCancel,
  onResubmit,
}) => {
  const { t } = useTranslation();

  return (
    <td className="py-3.5 px-4 text-right whitespace-nowrap">
      <div className="inline-flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={onView}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("common.view", "View")}</span>
        </button>

        {canCancelPending && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 transition-colors"
          >
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("volunteer.cancelValidation", "Cancel Request")}</span>
          </button>
        )}

        {canResubmitRejected && (
          <button
            type="button"
            onClick={onResubmit}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("volunteer.resubmitValidation", "Resubmit")}</span>
          </button>
        )}

        {canEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("common.edit", "Edit")}</span>
          </button>
        )}

        {canDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("common.delete", "Delete")}</span>
          </button>
        )}
      </div>
    </td>
  );
};

/** Single ledger table row for a self-reported volunteer hours record. */
const HoursLedgerRow: React.FC<{
  record: SelfReportedHoursDisplay;
  onView: (_id: string) => void;
  onEdit: (_id: string) => void;
  onDelete: (_id: string) => void;
  onCancelValidation?: (_requestId: string) => void;
  onResubmitValidation?: (_requestId: string) => void;
}> = ({
  record,
  onView,
  onEdit,
  onDelete,
  onCancelValidation,
  onResubmitValidation,
}) => {
  const { t } = useTranslation();

  const activityTypeLabel =
    ACTIVITY_TYPE_LABELS[record.activityType] || "Unknown";

  const hasAdjustedHours =
    record.validationStatus === ValidationStatus.VALIDATED &&
    record.approvedHours !== undefined &&
    record.approvedHours !== record.hours;

  const displayHours = hasAdjustedHours
    ? (record.approvedHours as number)
    : record.hours;

  const rejectionReasonLabel = record.rejectionReason
    ? REJECTION_REASON_LABELS[record.rejectionReason]
    : undefined;

  const canCancelPending =
    record.validationStatus === ValidationStatus.PENDING &&
    Boolean(record.validationRequestId) &&
    Boolean(onCancelValidation);

  const canResubmitRejected =
    record.validationStatus === ValidationStatus.REJECTED &&
    Boolean(record.validationRequestId) &&
    record.daysUntilExpiration !== undefined &&
    Boolean(onResubmitValidation);

  const handleView = useCallback(() => onView(record.id), [onView, record.id]);
  const handleEdit = useCallback(() => onEdit(record.id), [onEdit, record.id]);
  const handleDelete = useCallback(
    () => onDelete(record.id),
    [onDelete, record.id],
  );
  const handleCancel = useCallback(() => {
    if (record.validationRequestId && onCancelValidation) {
      onCancelValidation(record.validationRequestId);
    }
  }, [record.validationRequestId, onCancelValidation]);
  const handleResubmit = useCallback(() => {
    if (record.validationRequestId && onResubmitValidation) {
      onResubmitValidation(record.validationRequestId);
    }
  }, [record.validationRequestId, onResubmitValidation]);

  return (
    <tr className="hover:bg-gray-50/80 dark:hover:bg-gray-800/50 transition-colors align-top">
      <LedgerOrgCell
        record={record}
        activityTypeLabel={activityTypeLabel}
        hasAdjustedHours={hasAdjustedHours}
        rejectionReasonLabel={rejectionReasonLabel}
      />

      {/* Date & Location */}
      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">
        <div className="font-medium text-gray-800 dark:text-gray-200">
          {formatDate(record.activityDate, false)}
        </div>
        <div className="text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-1">
          {record.location ? (
            <>
              <MapPin className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
              <span>{record.location}</span>
            </>
          ) : (
            <span>—</span>
          )}
        </div>
      </td>

      {/* Hours */}
      <td className="py-3.5 px-4 text-right whitespace-nowrap">
        <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
          {displayHours}{" "}
          <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
            {displayHours === 1
              ? t("volunteer.hourSingular", "hour")
              : t("volunteer.hours", "hours")}
          </span>
        </div>
        {hasAdjustedHours && (
          <div className="text-xs text-gray-400 dark:text-gray-500 tabular-nums">
            ({record.hours} {t("volunteer.submittedLabel", "submitted")})
          </div>
        )}
      </td>

      {/* Status */}
      <td className="py-3.5 px-4 whitespace-nowrap">
        <ValidationStatusBadge
          status={record.validationStatus}
          daysUntilExpiration={record.daysUntilExpiration}
        />
      </td>

      <LedgerActionsCell
        canCancelPending={canCancelPending}
        canResubmitRejected={canResubmitRejected}
        canEdit={record.canEdit}
        canDelete={record.canDelete}
        onView={handleView}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onCancel={handleCancel}
        onResubmit={handleResubmit}
      />
    </tr>
  );
};

/** Empty state shown when no volunteer hours match the current filters or none exist. */
const EmptyHoursState: React.FC<{ hasActiveFilters: boolean }> = ({
  hasActiveFilters,
}) => {
  const { t } = useTranslation();

  return (
    <div className="text-center py-12 border border-dashed border-gray-200 dark:border-gray-700 rounded-lg">
      <ClipboardList className="h-10 w-10 text-gray-300 dark:text-gray-600 mx-auto mb-3" />
      <h3 className="text-base font-medium text-gray-900 dark:text-gray-100 mb-1">
        {hasActiveFilters
          ? t("volunteer.noMatchingRecords", "No matching records")
          : t("volunteer.noHoursLogged", "No volunteer hours logged yet")}
      </h3>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        {hasActiveFilters
          ? t(
              "volunteer.adjustFilters",
              "Try adjusting your filters to find records.",
            )
          : t(
              "volunteer.startLogging",
              "Start by logging your first volunteer hours.",
            )}
      </p>
    </div>
  );
};

/** Ledger table rendering filtered self-reported volunteer hours records. */
const HoursLedgerTable: React.FC<{
  records: SelfReportedHoursDisplay[];
  onView: (_id: string) => void;
  onEdit: (_id: string) => void;
  onDelete: (_id: string) => void;
  onCancelValidation?: (_requestId: string) => void;
  onResubmitValidation?: (_requestId: string) => void;
}> = ({
  records,
  onView,
  onEdit,
  onDelete,
  onCancelValidation,
  onResubmitValidation,
}) => {
  const { t } = useTranslation();

  return (
    <div className="overflow-x-auto border border-gray-200 dark:border-gray-800 rounded-lg">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/70 text-xs font-medium text-gray-500 dark:text-gray-400">
            <th scope="col" className="py-2.5 px-4">
              {t("volunteer.tableOrgActivity", "Organization & Activity")}
            </th>
            <th scope="col" className="py-2.5 px-4 whitespace-nowrap">
              {t("volunteer.tableDateLocation", "Date & Location")}
            </th>
            <th
              scope="col"
              className="py-2.5 px-4 text-right whitespace-nowrap"
            >
              {t("volunteer.tableHours", "Hours")}
            </th>
            <th scope="col" className="py-2.5 px-4 whitespace-nowrap">
              {t("volunteer.statusFilter", "Status")}
            </th>
            <th
              scope="col"
              className="py-2.5 px-4 text-right whitespace-nowrap"
            >
              {t("common.actions", "Actions")}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200 dark:divide-gray-800 bg-white dark:bg-gray-900">
          {records.map((record) => (
            <HoursLedgerRow
              key={record.id}
              record={record}
              onView={onView}
              onEdit={onEdit}
              onDelete={onDelete}
              onCancelValidation={onCancelValidation}
              onResubmitValidation={onResubmitValidation}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};

interface SelfReportedHoursListProps {
  records: SelfReportedHoursDisplay[];
  loading: boolean;
  filters: SelfReportedHoursFilters;
  onFilterChange: (_filters: SelfReportedHoursFilters) => void;
  onView: (_id: string) => void;
  onEdit: (_id: string) => void;
  onDelete: (_id: string) => void;
  onCancelValidation?: (_requestId: string) => void;
  onResubmitValidation?: (_requestId: string) => void;
}

/**
 * Component displaying a filterable ledger table of self-reported hours records
 * @param props - Component props
 * @returns JSX element
 */
export const SelfReportedHoursList: React.FC<SelfReportedHoursListProps> = ({
  records,
  loading,
  filters,
  onFilterChange,
  onView,
  onEdit,
  onDelete,
  onCancelValidation,
  onResubmitValidation,
}) => {
  const [searchQuery, setSearchQuery] = useState("");

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchQuery(e.target.value);
    },
    [],
  );

  const handleStatusSelect = useCallback(
    (status: ValidationStatus | undefined) => {
      onFilterChange({
        ...filters,
        status,
      });
    },
    [filters, onFilterChange],
  );

  const handleActivityTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.target.value;
      onFilterChange({
        ...filters,
        activityType: value ? (value as ActivityType) : undefined,
      });
    },
    [filters, onFilterChange],
  );

  const handleDateFromChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onFilterChange({
        ...filters,
        dateFrom: e.target.value || undefined,
      });
    },
    [filters, onFilterChange],
  );

  const handleDateToChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onFilterChange({
        ...filters,
        dateTo: e.target.value || undefined,
      });
    },
    [filters, onFilterChange],
  );

  const clearFilters = useCallback(() => {
    setSearchQuery("");
    onFilterChange({});
  }, [onFilterChange]);

  const hasActiveFilters = Boolean(
    filters.status ||
    filters.activityType ||
    filters.dateFrom ||
    filters.dateTo ||
    searchQuery.trim(),
  );

  const visibleRecords = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return records;
    return records.filter((record) => {
      const org = (record.organizationDisplayName || "").toLowerCase();
      const desc = (record.description || "").toLowerCase();
      const loc = (record.location || "").toLowerCase();
      const typeLabel = (
        ACTIVITY_TYPE_LABELS[record.activityType] || ""
      ).toLowerCase();
      return (
        org.includes(query) ||
        desc.includes(query) ||
        loc.includes(query) ||
        typeLabel.includes(query)
      );
    });
  }, [records, searchQuery]);

  return (
    <div>
      {/* Unified Filter Toolbar */}
      <HoursFilterPanel
        filters={filters}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        onStatusSelect={handleStatusSelect}
        onActivityTypeChange={handleActivityTypeChange}
        onDateFromChange={handleDateFromChange}
        onDateToChange={handleDateToChange}
        onClearFilters={clearFilters}
        hasActiveFilters={hasActiveFilters}
      />

      {/* Records Ledger */}
      {loading && (
        <div className="flex justify-center py-12">
          <LoadingSpinner size="lg" />
        </div>
      )}
      {!loading && visibleRecords.length === 0 && (
        <EmptyHoursState hasActiveFilters={hasActiveFilters} />
      )}
      {!loading && visibleRecords.length > 0 && (
        <HoursLedgerTable
          records={visibleRecords}
          onView={onView}
          onEdit={onEdit}
          onDelete={onDelete}
          onCancelValidation={onCancelValidation}
          onResubmitValidation={onResubmitValidation}
        />
      )}
    </div>
  );
};

export default SelfReportedHoursList;
