import React, { useState, useCallback } from "react";
import { useSelfReportedHours } from "@/hooks/useSelfReportedHours";
import { SelfReportedHoursStats } from "./SelfReportedHoursStats";
import { SelfReportedHoursList } from "./SelfReportedHoursList";
import { SelfReportedHoursForm } from "./SelfReportedHoursForm";
import {
  SelfReportedHoursInput,
  SelfReportedHoursDisplay,
  ACTIVITY_TYPE_LABELS,
  REJECTION_REASON_LABELS,
  ValidationStatus,
} from "@/types/selfReportedHours";
import { formatDate } from "@/utils/date";
import { ValidationStatusBadge } from "./ValidationStatusBadge";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Plus, X, Info } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";

interface SelfReportedHoursDashboardProps {
  collapsed?: boolean;
  onToggle?: () => void;
}

type ViewMode = "list" | "create" | "edit" | "view";

/**
 * Main dashboard component for managing self-reported volunteer hours
 * @param props - Component props
 * @returns JSX element
 */
export const SelfReportedHoursDashboard: React.FC<
  SelfReportedHoursDashboardProps
> = ({ collapsed = false, onToggle }) => {
  const {
    hours,
    stats,
    loading,
    error,
    filters,
    setFilters,
    createHours,
    updateHours,
    deleteHours,
    cancelValidation,
    resubmitValidation,
    getHoursById,
  } = useSelfReportedHours();

  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [selectedRecord, setSelectedRecord] =
    useState<SelfReportedHoursDisplay | null>(null);
  const [isFormLoading, setIsFormLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const { t } = useTranslation();

  const toggleInfo = useCallback(() => {
    setShowInfo((prev) => !prev);
  }, []);

  const handleCreate = useCallback(() => {
    setSelectedRecord(null);
    setViewMode("create");
  }, []);

  const handleView = useCallback(
    async (id: string) => {
      const record = await getHoursById(id);
      if (record) {
        setSelectedRecord(record);
        setViewMode("view");
      }
    },
    [getHoursById],
  );

  const handleEdit = useCallback(
    async (id: string) => {
      const record = await getHoursById(id);
      if (record) {
        setSelectedRecord(record);
        setViewMode("edit");
      }
    },
    [getHoursById],
  );

  const handleDelete = useCallback((id: string) => {
    setDeleteConfirm(id);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (deleteConfirm) {
      const success = await deleteHours(deleteConfirm);
      if (success) {
        setDeleteConfirm(null);
      }
    }
  }, [deleteConfirm, deleteHours]);

  const cancelDelete = useCallback(() => {
    setDeleteConfirm(null);
  }, []);

  const handleFormSubmit = useCallback(
    async (data: SelfReportedHoursInput) => {
      setIsFormLoading(true);
      try {
        if (viewMode === "edit" && selectedRecord) {
          const success = await updateHours(selectedRecord.id, data);
          if (success) {
            setViewMode("list");
            setSelectedRecord(null);
          }
        } else {
          const success = await createHours(data);
          if (success) {
            setViewMode("list");
          }
        }
      } finally {
        setIsFormLoading(false);
      }
    },
    [viewMode, selectedRecord, createHours, updateHours],
  );

  const handleCancel = useCallback(() => {
    setViewMode("list");
    setSelectedRecord(null);
  }, []);

  const handleCancelValidation = useCallback(
    async (requestId: string) => {
      await cancelValidation(requestId);
    },
    [cancelValidation],
  );

  const handleResubmitValidation = useCallback(
    async (requestId: string) => {
      await resubmitValidation(requestId);
    },
    [resubmitValidation],
  );

  if (collapsed) {
    return null;
  }

  if (loading && !hours.length) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-6">
        <div className="flex justify-center py-12">
          <LoadingSpinner size="lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md p-6">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-700 dark:text-red-300">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg shadow-md">
      {/* Header */}
      <div className="p-6 border-b border-gray-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-semibold text-gray-900">
            {t("volunteer.volunteerHoursTitle", "Volunteer Hours")}
          </h2>
          <button
            type="button"
            onClick={toggleInfo}
            className={`p-1 rounded-full transition-colors ${
              showInfo
                ? "bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400"
                : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
            }`}
            title={t(
              "volunteer.aboutSelfReported",
              "About Self-Reported Hours",
            )}
          >
            <Info className="h-5 w-5" />
          </button>
        </div>
        <div className="flex items-center gap-3">
          {viewMode === "list" && (
            <Button onClick={handleCreate} icon={<Plus className="h-4 w-4" />}>
              {t("volunteer.logHoursButton", "Log Hours")}
            </Button>
          )}
          {onToggle && (
            <Button
              variant="ghost"
              onClick={onToggle}
              icon={<X className="h-4 w-4" />}
            >
              {t("common.close", "Close")}
            </Button>
          )}
        </div>

        {/* Info banner - toggled by (i) button */}
        {showInfo && (
          <div className="mt-4 p-4 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg">
            <div className="flex items-start gap-3">
              <Info className="h-5 w-5 text-blue-500 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-blue-800">
                <p className="font-medium">
                  {t(
                    "volunteer.aboutSelfReported",
                    "About Self-Reported Hours",
                  )}
                </p>
                <p className="mt-1">
                  {t(
                    "volunteer.selfReportedInfo",
                    "Only hours validated by verified organizations count toward the Global Impact Rankings. Hours for organizations not on our platform can be tracked but will be marked as \u201cUnvalidated\u201d until validation is received.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={toggleInfo}
                className="text-blue-400 hover:text-blue-600 flex-shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="p-6">
        {viewMode === "list" && (
          <>
            {/* Stats */}
            {stats?.recordCount > 0 && (
              <div className="mb-6">
                <SelfReportedHoursStats stats={stats} />
              </div>
            )}

            {/* List */}
            <SelfReportedHoursList
              records={hours}
              loading={loading}
              filters={filters}
              onFilterChange={setFilters}
              onView={handleView}
              onEdit={handleEdit}
              onDelete={handleDelete}
              onCancelValidation={handleCancelValidation}
              onResubmitValidation={handleResubmitValidation}
            />
          </>
        )}

        {(viewMode === "create" || viewMode === "edit") && (
          <div>
            <h3 className="text-lg font-medium text-gray-900 mb-4">
              {viewMode === "create"
                ? t("volunteer.logVolunteerHours", "Log Volunteer Hours")
                : t("volunteer.editRecord", "Edit Record")}
            </h3>
            <SelfReportedHoursForm
              initialData={
                selectedRecord
                  ? {
                      activityDate: selectedRecord.activityDate,
                      hours: selectedRecord.hours,
                      activityType: selectedRecord.activityType,
                      description: selectedRecord.description,
                      location: selectedRecord.location,
                      organizationId: selectedRecord.organizationId,
                      organizationName: selectedRecord.organizationName,
                      organizationContactEmail:
                        selectedRecord.organizationContactEmail,
                    }
                  : undefined
              }
              onSubmit={handleFormSubmit}
              onCancel={handleCancel}
              isEdit={viewMode === "edit"}
              isLoading={isFormLoading}
            />
          </div>
        )}

        {viewMode === "view" && selectedRecord && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-medium text-gray-900">
                {t("volunteer.recordDetails", "Record Details")}
              </h3>
              <Button variant="ghost" onClick={handleCancel}>
                {t("volunteer.backToList", "Back to List")}
              </Button>
            </div>
            <div className="space-y-4 bg-gray-50 dark:bg-gray-800 p-5 rounded-lg">
              <div className="flex items-center gap-3 flex-wrap">
                <ValidationStatusBadge
                  status={selectedRecord.validationStatus}
                  daysUntilExpiration={selectedRecord.daysUntilExpiration}
                />
                <span className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  {selectedRecord.approvedHours ?? selectedRecord.hours}{" "}
                  {t("volunteer.hours", "hours")}
                </span>
                {selectedRecord.approvedHours !== undefined &&
                  selectedRecord.approvedHours !== selectedRecord.hours && (
                    <span className="text-sm text-gray-500">
                      ({selectedRecord.hours}{" "}
                      {t("volunteer.submittedLabel", "submitted")})
                    </span>
                  )}
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-gray-500">
                    {t("volunteer.organization", "Organization")}
                  </dt>
                  <dd className="font-medium text-gray-900 dark:text-gray-100">
                    {selectedRecord.organizationDisplayName}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500">
                    {t("volunteer.activityTypeFilter", "Activity Type")}
                  </dt>
                  <dd className="font-medium text-gray-900 dark:text-gray-100">
                    {ACTIVITY_TYPE_LABELS[selectedRecord.activityType] ||
                      selectedRecord.activityType}
                  </dd>
                </div>
                <div>
                  <dt className="text-gray-500">
                    {t("contributions.date", "Date")}
                  </dt>
                  <dd className="font-medium text-gray-900 dark:text-gray-100">
                    {formatDate(selectedRecord.activityDate, false)}
                  </dd>
                </div>
                {selectedRecord.location && (
                  <div>
                    <dt className="text-gray-500">
                      {t("volunteer.detail.location", "Location")}
                    </dt>
                    <dd className="font-medium text-gray-900 dark:text-gray-100">
                      {selectedRecord.location}
                    </dd>
                  </div>
                )}
              </dl>
              <div>
                <p className="text-sm text-gray-500 mb-1">
                  {t("volunteer.description", "Description")}
                </p>
                <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap">
                  {selectedRecord.description}
                </p>
              </div>
              {selectedRecord.adjustmentNote && (
                <div className="p-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded text-sm text-amber-800 dark:text-amber-300">
                  <span className="font-medium">
                    {t("volunteer.adjustmentNote", "Adjustment note")}:
                  </span>{" "}
                  {selectedRecord.adjustmentNote}
                </div>
              )}
              {selectedRecord.validationStatus === ValidationStatus.REJECTED &&
                (selectedRecord.rejectionReason ||
                  selectedRecord.rejectionNotes) && (
                  <div className="p-3 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded text-sm text-red-700 dark:text-red-300">
                    <span className="font-medium">
                      {t("volunteer.rejectionReason", "Rejection reason")}:
                    </span>{" "}
                    {[
                      selectedRecord.rejectionReason
                        ? REJECTION_REASON_LABELS[
                            selectedRecord.rejectionReason
                          ]
                        : null,
                      selectedRecord.rejectionNotes,
                    ]
                      .filter(Boolean)
                      .join(" — ")}
                  </div>
                )}
            </div>
          </div>
        )}
      </div>

      {/* Delete confirmation modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-gray-900 rounded-lg p-6 max-w-md w-full mx-4">
            <h3 className="text-lg font-medium text-gray-900 mb-2">
              {t("volunteer.deleteRecord", "Delete Record?")}
            </h3>
            <p className="text-sm text-gray-600 mb-4">
              {t(
                "volunteer.deleteConfirmation",
                "Are you sure you want to delete this volunteer hours record? This action cannot be undone.",
              )}
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={cancelDelete}>
                {t("common.cancel", "Cancel")}
              </Button>
              <Button variant="danger" onClick={confirmDelete}>
                {t("common.delete", "Delete")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SelfReportedHoursDashboard;
