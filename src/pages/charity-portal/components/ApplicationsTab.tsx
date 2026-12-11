import React, { useCallback } from "react";
import { Briefcase, ClipboardList, CheckCircle, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTranslation } from "@/hooks/useTranslation";
import { formatDate } from "@/utils/date";

export interface VolunteerApplicationItem {
  id: string;
  full_name: string;
  created_at?: string;
  skills?: string[];
  experience?: string;
  opportunity?: {
    id: string;
    title: string;
  };
}

interface ApplicationsTabProps {
  pendingApplications: VolunteerApplicationItem[];
  onAccept: (_applicationId: string) => void;
  onReject: (_applicationId: string) => void;
  processingId?: string | null;
}

/** Tab panel listing pending volunteer applications with approve/reject actions. */
export const ApplicationsTab: React.FC<ApplicationsTabProps> = ({
  pendingApplications,
  onAccept,
  onReject,
  processingId = null,
}) => {
  const { t } = useTranslation();

  const handleAccept = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const applicationId = e.currentTarget.dataset.id;
      if (applicationId) onAccept(applicationId);
    },
    [onAccept],
  );

  const handleReject = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const applicationId = e.currentTarget.dataset.id;
      if (applicationId) onReject(applicationId);
    },
    [onReject],
  );

  return (
    <div className="bg-white rounded-xl shadow-md border border-gray-200 mb-8">
      <div className="p-6 border-b border-gray-200">
        <h2 className="text-xl font-semibold text-gray-900">
          {t("volunteer.pendingApplications", "Pending Applications")}
        </h2>
      </div>
      <div className="p-4 sm:p-6 space-y-4">
        {pendingApplications.length > 0 ? (
          pendingApplications.map((application) => {
            const isProcessing = processingId === application.id;
            return (
              <div
                key={application.id}
                className="bg-gray-50 border border-gray-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:justify-between sm:items-start gap-4 hover:shadow-sm transition-shadow"
              >
                <div className="flex-grow">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h3 className="text-lg font-medium text-gray-900">
                      {application.full_name}
                    </h3>
                    {application.created_at && (
                      <span className="text-xs text-gray-500">
                        {formatDate(application.created_at)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 flex items-center gap-2 mt-1">
                    <Briefcase className="h-4 w-4 text-emerald-500" />
                    {t("volunteer.appliedFor", "Applied for")}:{" "}
                    <span className="font-medium">
                      {application.opportunity?.title ||
                        t(
                          "volunteer.unknownOpportunity",
                          "Unknown Opportunity",
                        )}
                    </span>
                  </p>
                  {application.experience && (
                    <p className="text-sm text-gray-600 bg-white rounded-lg p-3 mt-2 border border-gray-100">
                      {application.experience}
                    </p>
                  )}
                  {Array.isArray(application.skills) &&
                    application.skills.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {application.skills.slice(0, 6).map((skill) => (
                          <span
                            key={skill}
                            className="px-2 py-0.5 text-xs bg-emerald-50 text-emerald-700 rounded-full font-medium"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    )}
                </div>
                <div className="flex gap-2 sm:ml-4 shrink-0">
                  <Button
                    className="flex flex-1 sm:flex-none items-center justify-center gap-2 min-h-[44px] sm:min-h-0"
                    data-id={application.id}
                    onClick={handleAccept}
                    disabled={isProcessing}
                  >
                    <CheckCircle className="h-4 w-4" />
                    {t("volunteer.accept", "Accept")}
                  </Button>
                  <Button
                    variant="secondary"
                    className="flex flex-1 sm:flex-none items-center justify-center gap-2 min-h-[44px] sm:min-h-0"
                    data-id={application.id}
                    onClick={handleReject}
                    disabled={isProcessing}
                  >
                    <X className="h-4 w-4" />
                    {t("volunteer.reject", "Reject")}
                  </Button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-16 text-center">
            <div className="mx-auto w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
              <ClipboardList className="h-8 w-8 text-green-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-900 mb-2">
              {t("volunteer.noApplications", "No pending applications")}
            </h3>
            <p className="text-gray-500 max-w-sm mx-auto">
              {t(
                "volunteer.noPendingApplications",
                "No pending applications to review.",
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default ApplicationsTab;
