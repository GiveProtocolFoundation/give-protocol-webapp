import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Briefcase, Clock, CheckCircle, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import { useTranslation } from "@/hooks/useTranslation";
import { formatDate } from "@/utils/date";
import { Logger } from "@/utils/logger";

interface MyApplicationRow {
  id: string;
  status: string;
  created_at: string;
  opportunity?: {
    id: string;
    title: string;
  } | null;
}

const STATUS_BADGES: Record<string, { className: string; fallback: string }> = {
  approved: {
    className: "bg-green-100 text-green-800",
    fallback: "Approved",
  },
  pending: {
    className: "bg-yellow-100 text-yellow-800",
    fallback: "Pending",
  },
  rejected: {
    className: "bg-red-100 text-red-800",
    fallback: "Rejected",
  },
};

/** Displays the signed-in volunteer's own opportunity applications and their statuses. */
export const MyVolunteerApplications: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [applications, setApplications] = useState<MyApplicationRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user?.id) {
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    /** Load the signed-in volunteer's own applications. */
    const fetchOwnApplications = async () => {
      try {
        const { data, error } = await supabase
          .from("volunteer_applications")
          .select(
            `
            id,
            status,
            created_at,
            opportunity:opportunity_id (
              id,
              title
            )
          `,
          )
          .eq("applicant_id", user.id)
          .order("created_at", { ascending: false });

        if (error) {
          Logger.warn("Failed to fetch user volunteer applications", {
            error,
            userId: user.id,
          });
          return;
        }
        if (!cancelled && Array.isArray(data)) {
          setApplications(data as unknown as MyApplicationRow[]);
        }
      } catch (err) {
        Logger.warn("Exception fetching user volunteer applications", {
          error: err,
          userId: user.id,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchOwnApplications();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  if (loading || applications.length === 0) {
    return null;
  }

  return (
    <div className="bg-white rounded-lg shadow-md mb-8">
      <div className="p-6 border-b border-gray-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Briefcase className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-gray-900">
            {t("volunteer.myApplications", "My Volunteer Applications")}
          </h2>
        </div>
        <Link
          to="/volunteer-opportunities"
          className="text-sm font-medium text-emerald-600 hover:text-emerald-700"
        >
          {t("volunteer.browseOpportunities", "Browse Opportunities")}
        </Link>
      </div>
      <ul className="divide-y divide-gray-200">
        {applications.map((app) => {
          const badge = STATUS_BADGES[app.status] || {
            className: "bg-gray-100 text-gray-800",
            fallback: app.status,
          };
          return (
            <li
              key={app.id}
              className="p-4 sm:px-6 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                {app.opportunity?.id ? (
                  <Link
                    to={`/volunteer-opportunities/${app.opportunity.id}`}
                    className="text-sm font-medium text-gray-900 hover:text-emerald-700 truncate block"
                  >
                    {app.opportunity.title}
                  </Link>
                ) : (
                  <span className="text-sm font-medium text-gray-900">
                    {t("volunteer.unknownOpportunity", "Unknown Opportunity")}
                  </span>
                )}
                <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatDate(app.created_at)}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-full shrink-0 ${badge.className}`}
              >
                {app.status === "approved" && (
                  <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {app.status === "rejected" && (
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {t(`status.${app.status}`, badge.fallback)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default MyVolunteerApplications;
