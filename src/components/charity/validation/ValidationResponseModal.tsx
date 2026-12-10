import React, { useState, useCallback } from "react";
import { useTranslation } from "@/hooks/useTranslation";
import { Button } from "@/components/ui/Button";
import { RejectionReasonSelect } from "./RejectionReasonSelect";
import {
  RejectionReason,
  ValidationQueueItem,
  ACTIVITY_TYPE_LABELS,
  MIN_HOURS_PER_RECORD,
  MAX_HOURS_PER_RECORD,
} from "@/types/selfReportedHours";
import { formatDate } from "@/utils/date";
import {
  X,
  CheckCircle,
  XCircle,
  User,
  Calendar,
  Clock,
  MapPin,
  FileText,
  SlidersHorizontal,
} from "lucide-react";

interface ValidationResponseModalProps {
  item: ValidationQueueItem;
  isOpen: boolean;
  onClose: () => void;
  onApprove: (
    _requestId: string,
    _approvedHours?: number,
    _adjustmentNote?: string,
  ) => Promise<boolean>;
  onReject: (
    _requestId: string,
    _reason: RejectionReason,
    _notes?: string,
  ) => Promise<boolean>;
}

/** Single field in the activity details grid showing an icon, label, and value. */
function ActivityDetailField({
  icon: Icon,
  label,
  value,
}: {
  icon: React.FC<{ className?: string }>;
  label: string;
  value: string;
}): React.ReactElement {
  return (
    <div className="flex items-start gap-2">
      <Icon className="h-5 w-5 text-gray-400 mt-0.5" />
      <div>
        <p className="text-sm text-gray-500">{label}</p>
        <p className="font-medium text-gray-900">{value}</p>
      </div>
    </div>
  );
}

/**
 * Modal for approving or rejecting validation requests
 * @param props - Component props
 * @returns JSX element
 */
export const ValidationResponseModal: React.FC<
  ValidationResponseModalProps
> = ({ item, isOpen, onClose, onApprove, onReject }) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"view" | "adjust" | "reject">("view");
  const [adjustedHours, setAdjustedHours] = useState<string>(
    String(item.hours),
  );
  const [adjustmentNote, setAdjustmentNote] = useState("");
  const [rejectionReason, setRejectionReason] = useState<RejectionReason | "">(
    "",
  );
  const [rejectionNotes, setRejectionNotes] = useState("");
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState(false);

  const handleApprove = useCallback(async () => {
    try {
      setProcessing(true);
      const success = await onApprove(item.id);
      if (success) {
        onClose();
      }
    } finally {
      setProcessing(false);
    }
  }, [item.id, onApprove, onClose]);

  const handleStartAdjust = useCallback(() => {
    setAdjustedHours(String(item.hours));
    setAdjustmentNote("");
    setError("");
    setMode("adjust");
  }, [item.hours]);

  const handleAdjustedHoursChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setAdjustedHours(e.target.value);
      setError("");
    },
    [],
  );

  const handleAdjustmentNoteChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setAdjustmentNote(e.target.value);
    },
    [],
  );

  const handleConfirmAdjust = useCallback(async () => {
    const parsed = Number.parseFloat(adjustedHours);
    if (
      Number.isNaN(parsed) ||
      parsed < MIN_HOURS_PER_RECORD ||
      parsed > MAX_HOURS_PER_RECORD
    ) {
      setError(
        t(
          "modal.validation.invalidAdjustedHours",
          `Hours must be between ${MIN_HOURS_PER_RECORD} and ${MAX_HOURS_PER_RECORD}`,
        ),
      );
      return;
    }

    try {
      setProcessing(true);
      const success = await onApprove(
        item.id,
        parsed,
        adjustmentNote.trim() || undefined,
      );
      if (success) {
        onClose();
      }
    } finally {
      setProcessing(false);
    }
  }, [adjustedHours, adjustmentNote, item.id, onApprove, onClose, t]);

  const handleStartReject = useCallback(() => {
    setMode("reject");
    setError("");
  }, []);

  const handleCancelSubMode = useCallback(() => {
    setMode("view");
    setRejectionReason("");
    setRejectionNotes("");
    setAdjustmentNote("");
    setError("");
  }, []);

  const handleConfirmReject = useCallback(async () => {
    if (!rejectionReason) {
      setError(t("modal.validation.selectReasonError"));
      return;
    }

    try {
      setProcessing(true);
      const success = await onReject(
        item.id,
        rejectionReason,
        rejectionNotes || undefined,
      );
      if (success) {
        onClose();
      }
    } finally {
      setProcessing(false);
    }
  }, [item.id, rejectionReason, rejectionNotes, onReject, onClose, t]);

  const handleReasonChange = useCallback((reason: RejectionReason | "") => {
    setRejectionReason(reason);
    if (reason) setError("");
  }, []);

  const handleNotesChange = useCallback((notes: string) => {
    setRejectionNotes(notes);
  }, []);

  const handleOverlayClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) {
        onClose();
      }
    },
    [onClose],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        onClose();
      }
    },
    [onClose],
  );

  if (!isOpen) return null;

  const activityTypeLabel =
    ACTIVITY_TYPE_LABELS[item.activityType] || "Unknown";

  return (
    <div
      role="presentation"
      className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
      onClick={handleOverlayClick}
      onKeyDown={handleKeyDown}
    >
      <dialog
        open
        className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto m-0 p-0"
        aria-modal="true"
        aria-labelledby="validation-modal-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-200">
          <h2
            id="validation-modal-title"
            className="text-xl font-semibold text-gray-900"
          >
            {mode === "reject"
              ? t("modal.validation.rejectTitle")
              : mode === "adjust"
                ? t("modal.validation.adjustTitle", "Adjust & Approve Hours")
                : t("modal.validation.reviewTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {mode === "view" && (
            <>
              {/* Volunteer Info */}
              <h3 className="text-sm font-medium text-gray-500 mb-2">
                {t("modal.validation.volunteer")}
              </h3>
              <div className="flex items-center gap-3 mb-6">
                <User className="h-10 w-10 p-2.5 bg-emerald-100 rounded-full text-emerald-600" />
                <p className="font-medium text-gray-900">
                  {item.volunteerName}
                </p>
              </div>

              {/* Activity Details */}
              <div className="bg-gray-50 rounded-lg p-4 mb-6">
                <h3 className="text-sm font-medium text-gray-500 mb-3">
                  {t("modal.validation.activityDetails")}
                </h3>
                <div className="grid grid-cols-2 gap-4">
                  <ActivityDetailField
                    icon={Calendar}
                    label={t("modal.validation.date")}
                    value={formatDate(item.activityDate, false)}
                  />
                  <ActivityDetailField
                    icon={Clock}
                    label={t("modal.validation.hours")}
                    value={`${item.hours} ${item.hours === 1 ? t("modal.validation.hour") : t("modal.validation.hours")}`}
                  />
                  <ActivityDetailField
                    icon={FileText}
                    label={t("modal.validation.activityType")}
                    value={activityTypeLabel}
                  />
                  {item.location && (
                    <ActivityDetailField
                      icon={MapPin}
                      label={t("modal.validation.location")}
                      value={item.location}
                    />
                  )}
                </div>
              </div>

              {/* Description */}
              <div className="mb-6">
                <h3 className="text-sm font-medium text-gray-500 mb-2">
                  {t("modal.validation.description")}
                </h3>
                <p className="text-gray-700 bg-gray-50 rounded-lg p-4">
                  {item.description}
                </p>
              </div>

              {/* Request Info */}
              <div className="text-sm text-gray-500 mb-6">
                <p>
                  {t("modal.validation.submitted")}{" "}
                  {formatDate(item.createdAt, true)}
                  {item.daysRemaining !== undefined && (
                    <span className="ml-2 text-amber-600">
                      {t("modal.validation.daysRemaining", {
                        count: item.daysRemaining,
                      })}
                    </span>
                  )}
                </p>
                {item.isResubmission && (
                  <p className="mt-1 text-amber-600 font-medium">
                    {t("modal.validation.appealNote")}
                  </p>
                )}
              </div>
            </>
          )}
          {mode === "adjust" && (
            <div className="mb-6 space-y-4">
              <p className="text-gray-600">
                {t(
                  "modal.validation.adjustPrompt",
                  "Adjust the verified hours before approving. The originally submitted hours will remain recorded for audit transparency.",
                )}
              </p>
              <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-600">
                {t("modal.validation.submittedHoursLabel", "Submitted hours")}:{" "}
                <span className="font-semibold text-gray-900">
                  {item.hours}
                </span>
              </div>
              <div>
                <label
                  htmlFor="adjusted-hours-input"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  {t("modal.validation.approvedHoursLabel", "Approved Hours")}
                </label>
                <input
                  id="adjusted-hours-input"
                  type="number"
                  step="0.25"
                  min={MIN_HOURS_PER_RECORD}
                  max={MAX_HOURS_PER_RECORD}
                  value={adjustedHours}
                  onChange={handleAdjustedHoursChange}
                  className="block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-emerald-500 focus:border-emerald-500"
                />
              </div>
              <div>
                <label
                  htmlFor="adjustment-note-input"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  {t(
                    "modal.validation.adjustmentNoteLabel",
                    "Adjustment Note (optional)",
                  )}
                </label>
                <textarea
                  id="adjustment-note-input"
                  rows={3}
                  value={adjustmentNote}
                  onChange={handleAdjustmentNoteChange}
                  placeholder={t(
                    "modal.validation.adjustmentNotePlaceholder",
                    "Explain why the hours were adjusted...",
                  )}
                  className="block w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-emerald-500 focus:border-emerald-500"
                />
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
            </div>
          )}
          {mode === "reject" && (
            /* Rejection Form */
            <div className="mb-6">
              <p className="text-gray-600 mb-4">
                {t("modal.validation.rejectPrompt")}
              </p>
              <RejectionReasonSelect
                value={rejectionReason}
                notes={rejectionNotes}
                onReasonChange={handleReasonChange}
                onNotesChange={handleNotesChange}
                error={error}
              />
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 p-6 border-t border-gray-200 bg-gray-50">
          {mode === "view" && (
            <>
              <Button
                variant="secondary"
                onClick={handleStartReject}
                disabled={processing}
                icon={<XCircle className="h-4 w-4" />}
              >
                {t("modal.validation.reject")}
              </Button>
              <Button
                variant="secondary"
                onClick={handleStartAdjust}
                disabled={processing}
                icon={<SlidersHorizontal className="h-4 w-4" />}
              >
                {t("modal.validation.adjustHours", "Adjust Hours")}
              </Button>
              <Button
                onClick={handleApprove}
                disabled={processing}
                icon={<CheckCircle className="h-4 w-4" />}
              >
                {processing
                  ? t("modal.validation.processing")
                  : t("modal.validation.approve")}
              </Button>
            </>
          )}
          {mode === "adjust" && (
            <>
              <Button
                variant="secondary"
                onClick={handleCancelSubMode}
                disabled={processing}
              >
                {t("modal.validation.back")}
              </Button>
              <Button
                onClick={handleConfirmAdjust}
                disabled={processing}
                icon={<CheckCircle className="h-4 w-4" />}
              >
                {processing
                  ? t("modal.validation.processing")
                  : t(
                      "modal.validation.confirmAdjustment",
                      "Approve Adjusted Hours",
                    )}
              </Button>
            </>
          )}
          {mode === "reject" && (
            <>
              <Button
                variant="secondary"
                onClick={handleCancelSubMode}
                disabled={processing}
              >
                {t("modal.validation.back")}
              </Button>
              <Button
                variant="danger"
                onClick={handleConfirmReject}
                disabled={processing || !rejectionReason}
              >
                {processing
                  ? t("modal.validation.processing")
                  : t("modal.validation.confirmRejection")}
              </Button>
            </>
          )}
        </div>
      </dialog>
    </div>
  );
};

export default ValidationResponseModal;
