import React from "react";
import {
  VolunteerHoursStats,
  ValidationStatus,
} from "@/types/selfReportedHours";
import { useTranslation } from "@/hooks/useTranslation";

interface SelfReportedHoursStatsProps {
  stats: VolunteerHoursStats;
}

/**
 * Component displaying aggregate statistics for volunteer hours
 * with a proportional progress bar and compact inline legend.
 * @param props - Component props
 * @returns JSX element
 */
export const SelfReportedHoursStats: React.FC<SelfReportedHoursStatsProps> = ({
  stats,
}) => {
  const { t } = useTranslation();

  const unvalidatedHours =
    stats.totalUnvalidatedHours + stats.totalExpiredHours;
  const unvalidatedCount =
    stats.recordsByStatus[ValidationStatus.UNVALIDATED] +
    stats.recordsByStatus[ValidationStatus.EXPIRED];

  const totalHours =
    stats.totalValidatedHours +
    stats.totalPendingHours +
    unvalidatedHours +
    stats.totalRejectedHours;

  const segments = [
    {
      key: "validated",
      label: t("volunteer.validatedHours", "Validated Hours"),
      value: stats.totalValidatedHours,
      count: stats.recordsByStatus[ValidationStatus.VALIDATED],
      barColor: "bg-emerald-500",
      dotColor: "bg-emerald-500",
      valueColor: "text-emerald-700 dark:text-emerald-400",
      hide: false,
    },
    {
      key: "pending",
      label: t("volunteer.pendingValidation", "Pending Validation"),
      value: stats.totalPendingHours,
      count: stats.recordsByStatus[ValidationStatus.PENDING],
      barColor: "bg-amber-500",
      dotColor: "bg-amber-500",
      valueColor: "text-amber-700 dark:text-amber-400",
      hide: false,
    },
    {
      key: "unvalidated",
      label: t("volunteer.unvalidatedHours", "Unvalidated Hours"),
      value: unvalidatedHours,
      count: unvalidatedCount,
      barColor: "bg-gray-400 dark:bg-gray-500",
      dotColor: "bg-gray-400 dark:bg-gray-500",
      valueColor: "text-gray-700 dark:text-gray-300",
      hide: false,
    },
    {
      key: "rejected",
      label: t("volunteer.rejectedLabel", "Rejected"),
      value: stats.totalRejectedHours,
      count: stats.recordsByStatus[ValidationStatus.REJECTED],
      barColor: "bg-red-500",
      dotColor: "bg-red-500",
      valueColor: "text-red-600 dark:text-red-400",
      hide: stats.totalRejectedHours === 0,
    },
  ].filter((segment) => !segment.hide);

  return (
    <div className="space-y-3">
      {/* Total Summary Line */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          <span className="font-semibold text-gray-900 dark:text-gray-100 tabular-nums">
            {totalHours.toFixed(1)} {t("volunteer.hoursUnit", "hrs")}
          </span>{" "}
          {t("volunteer.totalLoggedAcross", "logged across")}{" "}
          <span className="font-medium text-gray-900 dark:text-gray-100 tabular-nums">
            {stats.recordCount}
          </span>{" "}
          {stats.recordCount === 1
            ? t("volunteer.recordSingular", "record")
            : t("volunteer.recordPlural", "records")}
        </p>
      </div>

      {/* Proportional Progress Bar */}
      <div
        className="h-2.5 w-full rounded-full bg-gray-100 dark:bg-gray-800 border border-gray-200/80 dark:border-gray-700 overflow-hidden flex"
        role="img"
        aria-label={t(
          "volunteer.hoursBreakdownChart",
          "Volunteer hours breakdown by validation status",
        )}
      >
        {totalHours > 0 &&
          segments.map((seg) => {
            if (seg.value <= 0) return null;
            const widthPct = (seg.value / totalHours) * 100;
            return (
              <div
                key={seg.key}
                className={`${seg.barColor} h-full transition-all duration-300`}
                style={{ width: `${widthPct}%` }}
                title={`${seg.label}: ${seg.value.toFixed(1)} ${t("volunteer.hoursUnit", "hrs")}`}
              />
            );
          })}
      </div>

      {/* Inline Breakdown Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
        {segments.map((seg) => (
          <div key={seg.key} className="flex items-center gap-1.5">
            <span
              className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${seg.dotColor}`}
              aria-hidden="true"
            />
            <span className="text-gray-600 dark:text-gray-400">
              {seg.label}
            </span>
            <span className={`font-semibold tabular-nums ${seg.valueColor}`}>
              {seg.value.toFixed(1)} {t("volunteer.hoursUnit", "hrs")}
            </span>
            <span className="text-gray-400 dark:text-gray-500 tabular-nums">
              ({seg.count})
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default SelfReportedHoursStats;
