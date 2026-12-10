import React from "react";
import {
  SelfReportedHoursDisplay,
  ACTIVITY_TYPE_LABELS,
  REJECTION_REASON_LABELS,
  ValidationStatus,
} from "@/types/selfReportedHours";
import { formatDate } from "@/utils/date";
import { ValidationStatusBadge } from "./ValidationStatusBadge";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";

interface DetailFieldProps {
  label: string;
  children: React.ReactNode;
}

/**
 * One label/value pair in the record details list
 * @param props - Label and value
 * @returns JSX element
 */
function DetailField({
  label,
  children,
}: DetailFieldProps): React.ReactElement {
  return (
    <div>
      <dt className="text-gray-500">{label}</dt>
      <dd className="font-medium text-gray-900 dark:text-gray-100">
        {children}
      </dd>
    </div>
  );
}

/**
 * Combined rejection reason and notes for a rejected record
 * @param record - The self-reported hours record
 * @returns Text to show, or null when there is none
 */
function rejectionText(record: SelfReportedHoursDisplay): string | null {
  if (record.validationStatus !== ValidationStatus.REJECTED) return null;
  const parts = [
    record.rejectionReason
      ? REJECTION_REASON_LABELS[record.rejectionReason]
      : null,
    record.rejectionNotes,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" — ") : null;
}

interface SelfReportedRecordDetailsProps {
  record: SelfReportedHoursDisplay;
  onBack: () => void;
}

/**
 * Read-only view of one self-reported hours record
 * @param props - The record and a handler to return to the list
 * @returns JSX element
 */
export function SelfReportedRecordDetails({
  record,
  onBack,
}: SelfReportedRecordDetailsProps): React.ReactElement {
  const { t } = useTranslation();
  const adjusted =
    record.approvedHours !== undefined && record.approvedHours !== record.hours;
  const rejection = rejectionText(record);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-medium text-gray-900">
          {t("volunteer.recordDetails", "Record Details")}
        </h3>
        <Button variant="ghost" onClick={onBack}>
          {t("volunteer.backToList", "Back to List")}
        </Button>
      </div>
      <div className="space-y-4 bg-gray-50 dark:bg-gray-800 p-5 rounded-lg">
        <div className="flex items-center gap-3 flex-wrap">
          <ValidationStatusBadge
            status={record.validationStatus}
            daysUntilExpiration={record.daysUntilExpiration}
          />
          <span className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {record.approvedHours ?? record.hours}{" "}
            {t("volunteer.hours", "hours")}
          </span>
          {adjusted && (
            <span className="text-sm text-gray-500">
              ({record.hours} {t("volunteer.submittedLabel", "submitted")})
            </span>
          )}
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <DetailField label={t("volunteer.organization", "Organization")}>
            {record.organizationDisplayName}
          </DetailField>
          <DetailField
            label={t("volunteer.activityTypeFilter", "Activity Type")}
          >
            {ACTIVITY_TYPE_LABELS[record.activityType] || record.activityType}
          </DetailField>
          <DetailField label={t("contributions.date", "Date")}>
            {formatDate(record.activityDate, false)}
          </DetailField>
          {record.location && (
            <DetailField label={t("volunteer.detail.location", "Location")}>
              {record.location}
            </DetailField>
          )}
        </dl>
        <div>
          <p className="text-sm text-gray-500 mb-1">
            {t("volunteer.description", "Description")}
          </p>
          <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap">
            {record.description}
          </p>
        </div>
        {record.adjustmentNote && (
          <div className="p-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded text-sm text-amber-800 dark:text-amber-300">
            <span className="font-medium">
              {t("volunteer.adjustmentNote", "Adjustment note")}:
            </span>{" "}
            {record.adjustmentNote}
          </div>
        )}
        {rejection !== null && (
          <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded text-sm text-red-700 dark:text-red-300">
            <span className="font-medium">
              {t("volunteer.rejectionReason", "Rejection reason")}:
            </span>{" "}
            {rejection}
          </div>
        )}
      </div>
    </div>
  );
}
