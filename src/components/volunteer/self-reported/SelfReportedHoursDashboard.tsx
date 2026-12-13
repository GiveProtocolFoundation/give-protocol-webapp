import React, { useState, useCallback, useEffect } from "react";
import { useSelfReportedHours } from "@/hooks/useSelfReportedHours";
import { SelfReportedHoursStats } from "./SelfReportedHoursStats";
import { SelfReportedHoursList } from "./SelfReportedHoursList";
import { SelfReportedHoursForm } from "./SelfReportedHoursForm";
import {
  SelfReportedHoursInput,
  SelfReportedHoursDisplay,
} from "@/types/selfReportedHours";
import { SelfReportedRecordDetails } from "./SelfReportedRecordDetails";
import { Button } from "@/components/ui/Button";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Plus, X, Info } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";

interface SelfReportedHoursDashboardProps {
  collapsed?: boolean;
  onToggle?: () => void;
}

type ViewMode = "list" | "create" | "edit" | "view";

/** Dashboard title row with an info toggle button. */
const DashboardTitle: React.FC<{
  showInfo: boolean;
  onToggleInfo: () => void;
}> = ({ showInfo, onToggleInfo }) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-center gap-2">
      <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
        {t("volunteer.volunteerHoursTitle", "Volunteer Hours")}
      </h2>
      <button
        type="button"
        onClick={onToggleInfo}
        className={`p-1 rounded-full transition-colors ${
          showInfo
            ? "bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400"
            : "text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800"
        }`}
        title={t(
          "volunteer.aboutSelfReported",
          "About Self-Reported Hours",
        )}
        aria-expanded={showInfo}
      >
        <Info className="h-4 w-4" />
      </button>
    </div>
  );
};

/** Header bar for the volunteer hours dashboard with optional info banner. */
const DashboardHeader: React.FC<{
  showInfo: boolean;
  showLogButton: boolean;
  onToggleInfo: () => void;
  onCreate: () => void;
  onToggle?: () => void;
}> = ({ showInfo, showLogButton, onToggleInfo, onCreate, onToggle }) => {
  const { t } = useTranslation();

  return (
    <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-800">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DashboardTitle showInfo={showInfo} onToggleInfo={onToggleInfo} />
        <div className="flex items-center gap-2">
          {showLogButton && (
            <Button
              onClick={onCreate}
              size="sm"
              icon={<Plus className="h-4 w-4" />}
            >
              {t("volunteer.logHoursButton", "Log Hours")}
            </Button>
          )}
          {onToggle && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onToggle}
              icon={<X className="h-4 w-4" />}
            >
              {t("common.close", "Close")}
            </Button>
          )}
        </div>
      </div>

      {showInfo && (
        <div className="mt-3 p-3.5 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg flex items-start gap-3">
          <Info className="h-4 w-4 text-blue-500 flex-shrink-0 mt-0.5" />
          <div className="text-xs text-blue-800 dark:text-blue-200 flex-1">
            <p className="font-semibold">
              {t("volunteer.aboutSelfReported", "About Self-Reported Hours")}
            </p>
            <p className="mt-1 leading-relaxed">
              {t(
                "volunteer.selfReportedInfo",
                "Only hours validated by verified organizations count toward the Global Impact Rankings. Hours for organizations not on our platform can be tracked but will be marked as \u201cUnvalidated\u201d until validation is received.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleInfo}
            aria-label={t("common.close", "Close")}
            className="text-blue-400 hover:text-blue-600 dark:hover:text-blue-300 flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};

/** Modal header with a title and close button. */
const ModalHeader: React.FC<{
  id: string;
  title: string;
  onClose: () => void;
}> = ({ id, title, onClose }) => {
  const { t } = useTranslation();

  return (
    <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
      <h3
        id={id}
        className="text-lg font-semibold text-gray-900 dark:text-gray-100"
      >
        {title}
      </h3>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("common.close", "Close")}
        className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

/** Centered modal wrapper for creating or editing a volunteer hours record. */
const HoursFormModal: React.FC<{
  isEdit: boolean;
  selectedRecord: SelfReportedHoursDisplay | null;
  isLoading: boolean;
  onSubmit: (_data: SelfReportedHoursInput) => Promise<void>;
  onCancel: () => void;
}> = ({ isEdit, selectedRecord, isLoading, onSubmit, onCancel }) => {
  const { t } = useTranslation();

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="volunteer-hours-modal-title"
    >
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <ModalHeader
          id="volunteer-hours-modal-title"
          title={
            isEdit
              ? t("volunteer.editRecord", "Edit Record")
              : t("volunteer.logVolunteerHours", "Log Volunteer Hours")
          }
          onClose={onCancel}
        />
        <div className="p-6 overflow-y-auto">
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
            onSubmit={onSubmit}
            onCancel={onCancel}
            isEdit={isEdit}
            isLoading={isLoading}
          />
        </div>
      </div>
    </div>
  );
};

/** Confirmation dialog for deleting a self-reported volunteer hours record. */
const DeleteConfirmModal: React.FC<{
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ onCancel, onConfirm }) => {
  const { t } = useTranslation();

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-hours-modal-title"
    >
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-xl p-6 max-w-md w-full">
        <h3
          id="delete-hours-modal-title"
          className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2"
        >
          {t("volunteer.deleteRecord", "Delete Record?")}
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-5">
          {t(
            "volunteer.deleteConfirmation",
            "Are you sure you want to delete this volunteer hours record? This action cannot be undone.",
          )}
        </p>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>
            {t("common.cancel", "Cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {t("common.delete", "Delete")}
          </Button>
        </div>
      </div>
    </div>
  );
};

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

  useEffect(() => {
    if (viewMode === "list" && !deleteConfirm) return undefined;
    /** Closes any open modal or detail view when Escape is pressed. */
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (deleteConfirm) {
          setDeleteConfirm(null);
        } else if (viewMode !== "list") {
          setViewMode("list");
          setSelectedRecord(null);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [viewMode, deleteConfirm]);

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
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-sm p-6">
        <div className="flex justify-center py-12">
          <LoadingSpinner size="lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-sm p-6">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-700 dark:text-red-300">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl shadow-sm">
      <DashboardHeader
        showInfo={showInfo}
        showLogButton={viewMode === "list"}
        onToggleInfo={toggleInfo}
        onCreate={handleCreate}
        onToggle={onToggle}
      />

      {/* Content */}
      <div className="p-6 space-y-5">
        {viewMode === "view" && selectedRecord ? (
          <SelfReportedRecordDetails
            record={selectedRecord}
            onBack={handleCancel}
          />
        ) : (
          <>
            {stats?.recordCount > 0 && <SelfReportedHoursStats stats={stats} />}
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
      </div>

      {(viewMode === "create" || viewMode === "edit") && (
        <HoursFormModal
          isEdit={viewMode === "edit"}
          selectedRecord={selectedRecord}
          isLoading={isFormLoading}
          onSubmit={handleFormSubmit}
          onCancel={handleCancel}
        />
      )}

      {deleteConfirm && (
        <DeleteConfirmModal onCancel={cancelDelete} onConfirm={confirmDelete} />
      )}
    </div>
  );
};

export default SelfReportedHoursDashboard;
