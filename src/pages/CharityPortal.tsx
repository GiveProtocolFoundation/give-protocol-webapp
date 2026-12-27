import React, { useState, useEffect, useCallback, useRef } from "react";
import { Navigate, Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/hooks/useProfile";
import { Plus, Heart, RefreshCw, Wallet, Search } from "lucide-react";
import {
  ApplicationsTab,
  CausesTab,
  HoursVerificationTab,
  ImpactProfileTab,
  OpportunitiesTab,
  OrganizationProfileTab,
  StatsCards,
  TransactionsTab,
} from "./charity-portal/components";
import { Button } from "@/components/ui/Button";
import type { Transaction } from "@/types/contribution";
import { DonationExportModal } from "@/components/contribution/DonationExportModal";
import { WalletLinkModal } from "@/components/wallet/WalletLinkModal";
import { useTranslation } from "@/hooks/useTranslation";
import { useToast } from "@/contexts/ToastContext";
import { supabase } from "@/lib/supabase";
import { Logger } from "@/utils/logger";
import {
  FIAT_AMOUNT_COLUMNS,
  fiatChargedAmount,
  fiatUsdAmount,
  sumFiatUsd,
} from "@/utils/fiatAmounts";
import { CharityOnboardingChecklist } from "@/components/charity/CharityOnboardingChecklist";
import { VerificationBanner } from "@/components/charity/VerificationStatusBanner";
import { CharityFiatDisbursementsCard } from "@/components/charity/CharityFiatDisbursementsCard";
import { useCharityDashboardMeta } from "@/hooks/useCharityDashboardMeta";
import { getCharityFiatForwardingGrants } from "@/services/adminFiatForwardingService";
import type { CharityFiatForwardingGrant } from "@/types/adminFiatForwarding";

// Type definitions for Supabase data structures
interface DonationData {
  id?: string;
  amount?: string | number;
  amount_usd?: string | number | null;
  token_symbol?: string | null;
  tx_hash?: string | null;
  chain_id?: number | null;
  created_at?: string;
  donor_id?: string;
  donor?: {
    id: string;
    user_id?: string;
  };
}

interface HourData {
  id?: string;
  hours?: string | number;
  volunteer_id?: string;
  date_performed?: string;
  description?: string;
  volunteer?: {
    id: string;
    user_id?: string;
  };
}

interface EndorsementData {
  id: string;
}

interface VolunteerData {
  volunteer_id: string;
}

interface FiatDonationData {
  id?: string;
  amount_cents?: number;
  currency?: string;
  settled_gross_minor?: number | null;
  settlement_currency?: string | null;
  created_at?: string;
  donor_id?: string;
  donor_name?: string;
  payment_method?: string;
  disbursement_status?: string;
  status?: string;
}

type QueryError = { code: string; message: string } | null;

/** Volunteer data is null when it could not be loaded. */
interface BasicStatsData {
  donations: DonationData[];
  fiatDonations: FiatDonationData[];
  hours: HourData[] | null;
  validatedSelfReportedHours:
    | {
        hours?: string | number;
        approved_hours?: string | number | null;
        volunteer_id?: string;
      }[]
    | null;
  endorsements: EndorsementData[];
  volunteers: VolunteerData[] | null;
}

interface VolunteerApplication {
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

interface VolunteerHours {
  id: string;
  volunteer_id: string;
  volunteerName: string;
  hours: number;
  date_performed: string;
  description: string;
}

interface CharityOpportunity {
  id: string;
  title: string;
  description: string;
  skills: string[];
  commitment: string;
  location: string;
  type: string;
  work_language: string;
  status: string;
  created_at: string;
}

interface CharityCause {
  id: string;
  name: string;
  description: string;
  target_amount: number;
  raised_amount: number;
  category: string;
  image_url: string | null;
  location: string;
  timeline: string | null;
  status: string;
  created_at: string;
}

type TabKey =
  | "transactions"
  | "hours"
  | "applications"
  | "opportunities"
  | "causes"
  | "impact"
  | "organization";

interface TabDef {
  key: TabKey;
  labelKey: string;
  labelDefault: string;
  badge?: number;
}

/**
 * Tab navigation bar for the charity portal
 * @param tabs - Tab definitions with icons and badges
 * @param activeTab - Currently selected tab
 * @param onTabChange - Callback when a tab is clicked
 */
function CharityTabNav({
  tabs,
  activeTab,
  onTabChange,
}: {
  tabs: TabDef[];
  activeTab: TabKey;
  onTabChange: (_tab: TabKey) => void;
}) {
  const { t } = useTranslation();

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const tab = e.currentTarget.dataset.tab as TabKey;
      if (tab) onTabChange(tab);
    },
    [onTabChange],
  );

  return (
    <div className="mb-6 border-b border-line-subtle dark:border-line-subtle/15 overflow-x-auto">
      <div className="flex gap-1 min-w-max -mb-px" role="tablist">
        {tabs.map(({ key, labelKey, labelDefault, badge }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              data-tab={key}
              onClick={handleClick}
              role="tab"
              aria-selected={isActive}
              className={`relative px-4 py-3 text-sm transition-colors duration-200 border-b-[3px] -mb-px whitespace-nowrap ${
                isActive
                  ? "border-accent-base text-accent-base font-semibold"
                  : "border-transparent text-content-secondary font-medium hover:text-content-primary hover:border-line-subtle"
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {t(labelKey, labelDefault)}
                {badge !== undefined && badge > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 bg-accent-subtle/60 dark:bg-accent-subtle/30 text-accent-base text-[11px] font-semibold rounded-full border border-line-accent/30">
                    {badge}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Skeleton placeholder for a single stat card. */
function SkeletonStatCard() {
  return (
    <div className="bg-surface-raised rounded-xl p-6 shadow-md animate-pulse">
      <div className="flex items-center">
        <div className="h-14 w-14 bg-surface-sunken rounded-full" />
        <div className="ml-4 flex-1">
          <div className="h-4 bg-surface-sunken rounded w-24 mb-2" />
          <div className="h-8 bg-surface-sunken rounded w-20" />
        </div>
      </div>
    </div>
  );
}

/** Skeleton placeholder for content area. */
function SkeletonContent() {
  return (
    <div className="bg-surface-raised rounded-xl p-6 shadow-md animate-pulse">
      <div className="h-6 bg-surface-sunken rounded w-48 mb-6" />
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 bg-surface-sunken rounded-lg" />
        ))}
      </div>
    </div>
  );
}

/** Loading skeleton for the charity portal dashboard. */
function CharityPortalSkeleton() {
  return (
    <div className="min-h-screen bg-surface-base">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Skeleton Header */}
        <div className="mb-8 animate-pulse">
          <div className="h-9 bg-surface-sunken rounded w-64 mb-2" />
          <div className="h-5 bg-surface-sunken rounded w-80" />
        </div>
        {/* Skeleton Stats */}
        <div className="grid gap-6 mb-8 grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonStatCard key={i} />
          ))}
        </div>
        {/* Skeleton Tabs */}
        <div className="bg-surface-sunken rounded-xl p-1 mb-6 animate-pulse">
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-10 bg-surface-raised rounded-lg flex-1"
              />
            ))}
          </div>
        </div>
        {/* Skeleton Content */}
        <SkeletonContent />
      </div>
    </div>
  );
}

/** Global quick-nav search bar shown above the dashboard stats. */
function DashboardSearch({
  t,
}: {
  t: (_key: string, _fallback?: string) => string;
}) {
  return (
    <div className="relative mb-6">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-content-muted pointer-events-none" />
      <input
        type="search"
        aria-label={t("dashboard.search", "Search")}
        placeholder={t(
          "dashboard.searchPlaceholder",
          "Search projects, volunteers (Cmd+K)",
        )}
        className="w-full pl-10 pr-16 py-2.5 text-sm bg-surface-raised text-content-primary border border-line-subtle dark:border-line-subtle/15 rounded-lg shadow-sm placeholder:text-content-muted focus:outline-none focus:ring-2 focus:ring-accent-base/30 focus:border-accent-base transition"
      />
      <kbd className="hidden sm:inline-flex absolute right-3 top-1/2 -translate-y-1/2 items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium text-content-muted bg-surface-sunken border border-line-subtle dark:border-line-subtle/15 rounded">
        ⌘K
      </kbd>
    </div>
  );
}

/** Overview header with title, last-updated timestamp, and refresh button. */
function OverviewHeader({
  lastUpdatedText,
  onRefresh,
  t,
}: {
  lastUpdatedText: string;
  onRefresh: () => void;
  t: (_key: string, _fallback?: string) => string;
}) {
  return (
    <div className="flex items-center justify-between mb-4">
      <h2 className="text-lg font-semibold text-content-primary">
        {t("dashboard.overview", "Overview")}
      </h2>
      <div className="flex items-center gap-3 text-sm text-content-muted">
        {lastUpdatedText && (
          <span>
            {t("dashboard.lastUpdated", "Last updated")}: {lastUpdatedText}
          </span>
        )}
        <button
          onClick={onRefresh}
          className="p-2 text-content-secondary hover:bg-surface-sunken rounded-full transition-colors"
          title={t("common.refresh", "Refresh")}
          aria-label={t("dashboard.refreshData", "Refresh data")}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** Header for the charity portal with title and action buttons. */
function CharityPortalHeader({
  displayName,
  logoUrl,
  showActions,
  t,
}: {
  displayName?: string;
  logoUrl?: string | null;
  showActions: boolean;
  t: (_key: string, _fallback?: string) => string;
}) {
  const name = displayName || t("charity.dashboard", "Charity Dashboard");
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w: string) => w.charAt(0))
    .join("")
    .toUpperCase();

  return (
    <header className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-3">
        {logoUrl ? (
          <img
            src={logoUrl}
            alt={`${name} logo`}
            className="w-10 h-10 rounded-full object-cover border border-line-subtle shadow-sm flex-shrink-0"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-accent-base flex items-center justify-center flex-shrink-0">
            <span className="text-accent-on font-bold text-sm select-none">
              {initials}
            </span>
          </div>
        )}
        <div>
          <h1 className="text-3xl font-bold text-content-primary">{name}</h1>
          <p className="mt-1 text-content-secondary">
            {t("charity.subtitle", "Manage your charity dashboard")}
          </p>
        </div>
      </div>
      {showActions && (
        <nav className="mt-4 md:mt-0 flex flex-wrap gap-3">
          <Link to="/charity-portal/create-opportunity">
            <Button variant="primary" className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              {t("volunteer.createOpportunity", "Create Opportunity")}
            </Button>
          </Link>
          <Link to="/charity-portal/create-cause">
            <Button
              variant="ghost"
              className="flex items-center gap-2 border border-line-accent/40 text-accent-base hover:bg-accent-subtle/40 dark:hover:bg-accent-subtle/20"
            >
              <Heart className="h-4 w-4" />
              {t("cause.createCause", "Create Cause")}
            </Button>
          </Link>
        </nav>
      )}
    </header>
  );
}

interface ConfirmDeleteModalProps {
  type: "cause" | "opportunity";
  onConfirm: () => void;
  onCancel: () => void;
}

/** Modal asking the user to confirm before permanently deleting a cause or opportunity. */
function ConfirmDeleteModal({
  type,
  onConfirm,
  onCancel,
}: ConfirmDeleteModalProps) {
  const { t } = useTranslation();
  const label = type === "cause" ? "cause" : "opportunity";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="bg-surface-overlay rounded-xl shadow-xl p-6 max-w-sm w-full mx-4">
        <h2 className="text-lg font-semibold text-content-primary mb-2">
          {t("charity.portal.deleteTitle", { type: label })}
        </h2>
        <p className="text-content-secondary text-sm mb-6">
          {t("charity.portal.deleteDescription", { type: label })}
        </p>
        <div className="flex gap-3 justify-end">
          <Button variant="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            {t("common.delete")}
          </Button>
        </div>
      </div>
    </div>
  );
}

type TransactionsTabProps = React.ComponentProps<typeof TransactionsTab>;
type StatsCardsProps = React.ComponentProps<typeof StatsCards>;
type HoursTabProps = React.ComponentProps<typeof HoursVerificationTab>;
type OrganizationTabProps = React.ComponentProps<typeof OrganizationProfileTab>;

interface CharityTabPanelProps {
  activeTab: TabKey;
  profileId?: string;
  transactions: Transaction[];
  sortConfig: TransactionsTabProps["sortConfig"];
  onSort: TransactionsTabProps["onSort"];
  onShowExportModal: () => void;
  pendingHours: VolunteerHours[] | null;
  onVerifyHours: HoursTabProps["onVerify"];
  onRejectHours: HoursTabProps["onReject"];
  onExportHours: HoursTabProps["onExport"];
  pendingApplications: VolunteerApplication[];
  onAcceptApplication: (_applicationId: string) => void;
  onRejectApplication: (_applicationId: string) => void;
  processingApplicationId: string | null;
  opportunities: CharityOpportunity[];
  onEditOpportunity: (_id: string) => void;
  onDeleteOpportunity: (_id: string) => void;
  causes: CharityCause[];
  onEditCause: (_id: string) => void;
  onDeleteCause: (_id: string) => void;
  onLogoUploaded: OrganizationTabProps["onLogoUploaded"];
  onBannerUploaded: OrganizationTabProps["onBannerUploaded"];
}

/**
 * Renders the content for the selected charity portal tab.
 * @param props - The active tab plus the data and handlers each tab needs
 * @returns The active tab's panel, or null when it needs a profile that is missing
 */
function CharityTabPanel({
  activeTab,
  profileId,
  transactions,
  sortConfig,
  onSort,
  onShowExportModal,
  pendingHours,
  onVerifyHours,
  onRejectHours,
  onExportHours,
  pendingApplications,
  onAcceptApplication,
  onRejectApplication,
  processingApplicationId,
  opportunities,
  onEditOpportunity,
  onDeleteOpportunity,
  causes,
  onEditCause,
  onDeleteCause,
  onLogoUploaded,
  onBannerUploaded,
}: CharityTabPanelProps) {
  switch (activeTab) {
    case "transactions":
      return (
        <TransactionsTab
          transactions={transactions}
          sortConfig={sortConfig}
          onSort={onSort}
          onShowExportModal={onShowExportModal}
        />
      );
    case "hours":
      return profileId ? (
        <HoursVerificationTab
          pendingHours={pendingHours}
          profileId={profileId}
          onVerify={onVerifyHours}
          onReject={onRejectHours}
          onExport={onExportHours}
        />
      ) : null;
    case "applications":
      return (
        <ApplicationsTab
          pendingApplications={pendingApplications}
          onAccept={onAcceptApplication}
          onReject={onRejectApplication}
          processingId={processingApplicationId}
        />
      );
    case "opportunities":
      return (
        <OpportunitiesTab
          opportunities={opportunities}
          onEdit={onEditOpportunity}
          onDelete={onDeleteOpportunity}
        />
      );
    case "causes":
      return (
        <CausesTab
          causes={causes}
          onEdit={onEditCause}
          onDelete={onDeleteCause}
        />
      );
    case "impact":
      return profileId ? <ImpactProfileTab profileId={profileId} /> : null;
    case "organization":
      return profileId ? (
        <OrganizationProfileTab
          profileId={profileId}
          onLogoUploaded={onLogoUploaded}
          onBannerUploaded={onBannerUploaded}
        />
      ) : null;
    default:
      return null;
  }
}

/** Integrated notice shown when the charity has no receiving wallet configured. */
function CharityWalletBanner({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="bg-accent-subtle/30 dark:bg-accent-subtle/15 border-l-2 border-line-accent border-y border-r border-line-accent/30 rounded-r-md py-2.5 pl-4 pr-3 mb-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <Wallet className="h-4 w-4 text-accent-base shrink-0" />
        <p className="text-sm text-content-secondary truncate">
          <span className="font-medium text-content-primary">
            {t("charity.portal.walletNotConfigured")}
          </span>{" "}
          <span className="text-content-muted">
            {t("charity.portal.walletDonationNote")}
          </span>
        </p>
      </div>
      <button
        onClick={onOpen}
        className="text-sm font-medium text-accent-base hover:text-accent-hover hover:underline shrink-0"
      >
        {t("charity.portal.setupWallet")}
      </button>
    </div>
  );
}

/**
 * Formats a date as a human-readable relative timestamp.
 * @param date - The date to format
 * @param t - Translation function
 * @returns A translated relative time string or a locale time string
 */
function formatLastUpdated(
  date: Date,
  t: (_key: string, _opts?: string | Record<string, unknown>) => string,
): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return t("timestamp.justNow");
  if (diffMins === 1) return t("timestamp.oneMinuteAgo");
  if (diffMins < 60) return t("timestamp.minutesAgo", { count: diffMins });
  return date.toLocaleTimeString();
}

/** Charity management dashboard with tabs for transactions, volunteer hours, applications, opportunities, causes, and organization settings. */
export const CharityPortal: React.FC = () => {
  const { user, userType } = useAuth();
  const { showToast } = useToast();
  const userId = user?.id ?? null;
  const { profile, loading: profileLoading } = useProfile();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabKey>("transactions");
  const [deleteConfirm, setDeleteConfirm] = useState<{
    type: "cause" | "opportunity";
    id: string;
  } | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [sortConfig, setSortConfig] = useState<{
    key: "date" | "type" | "status" | "organization" | null;
    direction: "asc" | "desc";
  }>({ key: null, direction: "asc" });
  const { t } = useTranslation();

  // State for charity statistics
  const [charityStats, setCharityStats] = useState<StatsCardsProps["stats"]>({
    totalDonated: 0,
    volunteerHours: 0,
    skillsEndorsed: 0,
    activeVolunteers: 0,
  });

  // State for transactions, applications, hours, and opportunities
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fiatForwardingGrants, setFiatForwardingGrants] = useState<
    CharityFiatForwardingGrant[]
  >([]);
  const [pendingApplications, setPendingApplications] = useState<
    VolunteerApplication[]
  >([]);
  const [processingApplicationId, setProcessingApplicationId] = useState<
    string | null
  >(null);
  const [pendingHours, setPendingHours] = useState<VolunteerHours[] | null>([]);
  const [opportunities, setOpportunities] = useState<CharityOpportunity[]>([]);
  const [causes, setCauses] = useState<CharityCause[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const {
    ready: metaReady,
    walletAddress: charityWalletAddress,
    verification,
    onboardingState,
    orgName: charityOrgName,
    logoUrl: charityLogoUrl,
    bannerImageUrl: charityBannerImageUrl,
    isRestricted,
    showChecklist,
    showWalletBanner,
    dismissChecklist,
    setLogoUrl: setCharityLogoUrl,
    setBannerImageUrl: setCharityBannerImageUrl,
  } = useCharityDashboardMeta(userId, profile?.id);
  const isMountedRef = useRef(true);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleLogoUploaded = useCallback(
    (url: string | null) => {
      setCharityLogoUrl(url);
    },
    [setCharityLogoUrl],
  );

  const handleBannerUploaded = useCallback(
    (url: string | null) => {
      setCharityBannerImageUrl(url);
    },
    [setCharityBannerImageUrl],
  );

  // Helper function to fetch basic statistics data
  const fetchBasicStats = useCallback(
    async (charityId: string): Promise<BasicStatsData> => {
      try {
        // Fetch donations first (most critical)
        const donationsResult = await supabase
          .from("donations")
          .select("amount, amount_usd")
          .eq("charity_id", charityId);

        if (donationsResult.error) {
          Logger.error("Error fetching donations:", {
            error: donationsResult.error,
            charityId,
          });
          throw donationsResult.error;
        }

        // Fetch volunteer hours with better error handling
        let hoursResult: { data: HourData[] | null; error: QueryError } = {
          data: null,
          error: null,
        };
        let volunteersResult: {
          data: VolunteerData[] | null;
          error: QueryError;
        } = { data: null, error: null };

        try {
          hoursResult = await supabase
            .from("volunteer_hours")
            .select("hours")
            .eq("charity_id", charityId)
            .eq("status", "approved");

          if (hoursResult.error) {
            Logger.warn("Error fetching volunteer hours:", {
              error: hoursResult.error,
              charityId,
              errorCode: hoursResult.error.code,
              errorMessage: hoursResult.error.message,
            });
            hoursResult = { data: null, error: null }; // Shown as not loaded
          }
        } catch (err) {
          Logger.warn("Exception fetching volunteer hours:", {
            error: err,
            charityId,
          });
          hoursResult = { data: null, error: null };
        }

        try {
          volunteersResult = await supabase
            .from("volunteer_hours")
            .select("volunteer_id")
            .eq("charity_id", charityId)
            .eq("status", "approved");

          if (volunteersResult.error) {
            Logger.warn("Error fetching volunteers list:", {
              error: volunteersResult.error,
              charityId,
              errorCode: volunteersResult.error.code,
              errorMessage: volunteersResult.error.message,
            });
            volunteersResult = { data: null, error: null }; // Shown as not loaded
          }
        } catch (err) {
          Logger.warn("Exception fetching volunteers list:", {
            error: err,
            charityId,
          });
          volunteersResult = { data: null, error: null };
        }

        // Fetch skill endorsements with error handling
        let endorsementsResult = { data: [], error: null };
        try {
          endorsementsResult = await supabase
            .from("skill_endorsements")
            .select("id")
            .eq("recipient_id", charityId);

          if (endorsementsResult.error) {
            Logger.warn("Error fetching skill endorsements:", {
              error: endorsementsResult.error,
              charityId,
            });
            endorsementsResult = { data: [], error: null }; // Use empty data instead of failing
          }
        } catch (err) {
          Logger.warn("Exception fetching skill endorsements:", {
            error: err,
            charityId,
          });
          endorsementsResult = { data: [], error: null };
        }

        // Fetch completed fiat donations with error handling
        let fiatDonationsResult = { data: [], error: null };
        try {
          fiatDonationsResult = await supabase
            .from("fiat_donations")
            .select(`id, ${FIAT_AMOUNT_COLUMNS}, disbursement_status, status`)
            .eq("charity_id", charityId)
            .eq("status", "completed");

          if (fiatDonationsResult.error) {
            Logger.warn("Error fetching fiat donations:", {
              error: fiatDonationsResult.error,
              charityId,
            });
            fiatDonationsResult = { data: [], error: null };
          }
        } catch (err) {
          Logger.warn("Exception fetching fiat donations:", {
            error: err,
            charityId,
          });
          fiatDonationsResult = { data: [], error: null };
        }

        // Fetch validated self-reported hours for this charity
        let validatedSelfReportedResult: {
          data:
            | {
                hours?: string | number;
                approved_hours?: string | number | null;
                volunteer_id?: string;
              }[]
            | null;
          error: unknown;
        };
        try {
          validatedSelfReportedResult = await supabase
            .from("self_reported_hours")
            .select("hours, approved_hours, volunteer_id")
            .eq("organization_id", charityId)
            .eq("validation_status", "validated");

          if (validatedSelfReportedResult.error) {
            Logger.warn("Error fetching validated self-reported hours:", {
              error: validatedSelfReportedResult.error,
              charityId,
            });
            validatedSelfReportedResult = { data: null, error: null };
          }
        } catch (err) {
          Logger.warn("Exception fetching validated self-reported hours:", {
            error: err,
            charityId,
          });
          validatedSelfReportedResult = { data: null, error: null };
        }

        return {
          donations: Array.isArray(donationsResult.data)
            ? donationsResult.data
            : [],
          fiatDonations: Array.isArray(fiatDonationsResult.data)
            ? fiatDonationsResult.data
            : [],
          hours: Array.isArray(hoursResult.data) ? hoursResult.data : null,
          validatedSelfReportedHours: Array.isArray(
            validatedSelfReportedResult.data,
          )
            ? validatedSelfReportedResult.data
            : null,
          endorsements: Array.isArray(endorsementsResult.data)
            ? endorsementsResult.data
            : [],
          volunteers: Array.isArray(volunteersResult.data)
            ? volunteersResult.data
            : null,
        };
      } catch (err) {
        Logger.error("Critical error in fetchBasicStats:", {
          error: err,
          charityId,
        });
        throw err;
      }
    },
    [],
  );

  // Helper function to calculate statistics
  const calculateStats = useCallback((data: BasicStatsData) => {
    const cryptoDonated = data.donations.reduce((sum, donation) => {
      const usdAmount =
        donation?.amount_usd !== null && donation?.amount_usd !== undefined
          ? Number(donation.amount_usd)
          : donation?.amount
            ? Number(donation.amount)
            : 0;
      return sum + usdAmount;
    }, 0);

    const fiatDonated = sumFiatUsd(data.fiatDonations);

    const donationStats = {
      totalDonated: cryptoDonated + fiatDonated,
      skillsEndorsed: data.endorsements.length,
    };

    // A total with a missing part would look complete, so show none at all.
    if (!data.hours || !data.volunteers || !data.validatedSelfReportedHours) {
      return { ...donationStats, volunteerHours: null, activeVolunteers: null };
    }

    const formalHours = data.hours.reduce((sum, hour) => {
      const hourCount = hour?.hours ? Number(hour.hours) : 0;
      return sum + hourCount;
    }, 0);

    const selfReportedValidatedHours = data.validatedSelfReportedHours.reduce(
      (sum, record) => {
        const effectiveHours =
          record?.approved_hours !== null &&
          record?.approved_hours !== undefined
            ? Number(record.approved_hours)
            : record?.hours
              ? Number(record.hours)
              : 0;
        return sum + effectiveHours;
      },
      0,
    );

    const uniqueVolunteers = new Set<string>();
    data.volunteers.forEach((v) => {
      if (v?.volunteer_id) uniqueVolunteers.add(v.volunteer_id);
    });
    data.validatedSelfReportedHours.forEach((v) => {
      if (v?.volunteer_id) uniqueVolunteers.add(v.volunteer_id);
    });

    return {
      ...donationStats,
      volunteerHours: formalHours + selfReportedValidatedHours,
      activeVolunteers: uniqueVolunteers.size,
    };
  }, []);

  // Helper function to fetch and format detailed transactions
  const fetchTransactions = useCallback(async (charityId: string) => {
    // Fetch crypto donations
    const { data: detailedDonations, error } = await supabase
      .from("donations")
      .select(
        `
        id,
        amount,
        amount_usd,
        token_symbol,
        tx_hash,
        chain_id,
        created_at,
        donor:donor_id (
          id,
          user_id
        )
      `,
      )
      .eq("charity_id", charityId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const donationsList = Array.isArray(detailedDonations)
      ? detailedDonations
      : [];

    const cryptoTransactions: Transaction[] = donationsList.map((donation) => {
      const rawAmount = donation?.amount ? Number(donation.amount) : 0;
      const usdAmount =
        donation?.amount_usd !== null && donation?.amount_usd !== undefined
          ? Number(donation.amount_usd)
          : rawAmount;
      return {
        id: donation?.id || "",
        hash: donation?.tx_hash || undefined,
        chainId:
          donation?.chain_id !== null && donation?.chain_id !== undefined
            ? Number(donation.chain_id)
            : undefined,
        from: donation?.donor?.id || "",
        to: charityId,
        amount: rawAmount,
        cryptoType: donation?.token_symbol || "ETH",
        fiatValue: usdAmount,
        fee: rawAmount * 0.005,
        timestamp: donation?.created_at || new Date().toISOString(),
        status: "completed",
        purpose: "Donation",
        metadata: {
          organization: donation?.donor?.id
            ? `Donor (${donation.donor.id.substring(0, 8)}...)`
            : "Anonymous",
          donor: donation?.donor?.id
            ? `Donor (${donation.donor.id.substring(0, 8)}...)`
            : "Anonymous",
          category: "Donation",
        },
      };
    });

    // Fetch fiat donations
    let fiatTransactions: Transaction[] = [];
    try {
      const { data: fiatDonations, error: fiatError } = await supabase
        .from("fiat_donations")
        .select(
          `id, ${FIAT_AMOUNT_COLUMNS}, created_at, donor_name, payment_method, disbursement_status, status`,
        )
        .eq("charity_id", charityId)
        .order("created_at", { ascending: false });

      if (fiatError) {
        Logger.warn("Error fetching fiat donations for transactions:", {
          error: fiatError,
          charityId,
        });
      } else {
        const fiatList = Array.isArray(fiatDonations) ? fiatDonations : [];
        fiatTransactions = fiatList.map((fd) => ({
          id: fd.id || "",
          amount: fiatChargedAmount(fd),
          cryptoType: fd.currency || "USD",
          fiatValue: fiatUsdAmount(fd) ?? 0,
          timestamp: fd.created_at || new Date().toISOString(),
          status:
            fd.status === "completed"
              ? ("completed" as const)
              : ("pending" as const),
          purpose: "Fiat Donation",
          metadata: {
            organization: fd.donor_name || "Anonymous",
            donor: fd.donor_name || "Anonymous",
            category: "Fiat Donation",
            isFiatDonation: true,
            paymentMethod: fd.payment_method,
            disbursementStatus: fd.disbursement_status,
          },
        }));
      }
    } catch (err) {
      Logger.warn("Exception fetching fiat donations for transactions:", {
        error: err,
        charityId,
      });
    }

    // Merge and sort by date descending
    const allTransactions = [...cryptoTransactions, ...fiatTransactions];
    allTransactions.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
    return allTransactions;
  }, []);

  // Helper function to fetch volunteer applications
  const fetchVolunteerApplications = useCallback(async (charityId: string) => {
    const { data: opportunityIds, error: idsError } = await supabase
      .from("volunteer_opportunities")
      .select("id")
      .eq("charity_id", charityId);

    if (idsError) throw idsError;

    const validOpportunityIds =
      Array.isArray(opportunityIds) && opportunityIds.length > 0
        ? opportunityIds.map((opp) => opp.id).filter(Boolean)
        : [];

    if (validOpportunityIds.length === 0) {
      return [];
    }

    const { data: applications, error: applicationsError } = await supabase
      .from("volunteer_applications")
      .select(
        `
        id,
        full_name,
        created_at,
        skills,
        experience,
        opportunity:opportunity_id (
          id,
          title
        )
      `,
      )
      .eq("status", "pending")
      .in("opportunity_id", validOpportunityIds)
      .order("created_at", { ascending: false });

    if (applicationsError) throw applicationsError;

    return Array.isArray(applications) ? applications : [];
  }, []);

  // Helper function to fetch and format pending volunteer hours (null on failure)
  const fetchPendingHours = useCallback(async (charityId: string) => {
    try {
      const { data: pendingHoursData, error } = await supabase
        .from("volunteer_hours")
        .select("id, volunteer_id, hours, date_performed, description")
        .eq("charity_id", charityId)
        .eq("status", "pending")
        .order("created_at", { ascending: false });

      if (error) {
        Logger.warn("Error fetching pending volunteer hours:", {
          error,
          charityId,
          errorCode: error.code,
          errorMessage: error.message,
        });
        return null;
      }

      const pendingHoursList = Array.isArray(pendingHoursData)
        ? pendingHoursData
        : [];

      if (pendingHoursList.length === 0) return [];

      // Fetch volunteer display names from profiles via user_id
      const volunteerIds = [
        ...new Set(pendingHoursList.map((h) => h.volunteer_id).filter(Boolean)),
      ];
      const { data: profilesData } = await supabase
        .from("profiles")
        .select("user_id, name")
        .in("user_id", volunteerIds);

      const profileMap = new Map(
        (Array.isArray(profilesData) ? profilesData : []).map((p) => [
          p.user_id,
          p.name,
        ]),
      );

      return pendingHoursList.map((hour) => ({
        id: hour?.id || "",
        volunteer_id: hour?.volunteer_id || "",
        volunteerName:
          profileMap.get(hour?.volunteer_id) ?? "Anonymous Volunteer",
        hours: hour?.hours ? Number(hour.hours) : 0,
        date_performed: hour?.date_performed || new Date().toISOString(),
        description: hour?.description || "",
      }));
    } catch (err) {
      Logger.warn("Exception fetching pending volunteer hours:", {
        error: err,
        charityId,
      });
      return null;
    }
  }, []);

  // Helper function to fetch volunteer opportunities
  const fetchOpportunities = useCallback(async (charityId: string) => {
    try {
      const { data, error: fetchError } = await supabase
        .from("volunteer_opportunities")
        .select("*")
        .eq("charity_id", charityId)
        .order("created_at", { ascending: false });

      if (fetchError) {
        Logger.warn("Error fetching opportunities:", { error: fetchError });
        return [];
      }

      return Array.isArray(data) ? data : [];
    } catch (err) {
      Logger.warn("Exception fetching opportunities:", { error: err });
      return [];
    }
  }, []);

  // Helper function to fetch causes
  const fetchCauses = useCallback(async (charityId: string) => {
    try {
      const { data, error: fetchError } = await supabase
        .from("causes")
        .select("*")
        .eq("charity_id", charityId)
        .order("created_at", { ascending: false });

      if (fetchError) {
        Logger.warn("Error fetching causes:", { error: fetchError });
        return [];
      }

      return Array.isArray(data) ? data : [];
    } catch (err) {
      Logger.warn("Exception fetching causes:", { error: err });
      return [];
    }
  }, []);

  const fetchCharityData = useCallback(async () => {
    if (!profile?.id) return;

    try {
      setLoading(true);
      setError(false);

      Logger.info("Fetching charity data", { profileId: profile.id });

      // Fetch basic statistics data
      const basicData = await fetchBasicStats(profile.id);
      if (!isMountedRef.current) return;
      const stats = calculateStats(basicData);
      setCharityStats(stats);

      // Fetch detailed data in parallel
      const [
        formattedTransactions,
        applicationsList,
        formattedHours,
        opportunitiesList,
        causesList,
        forwardingGrantsList,
      ] = await Promise.all([
        fetchTransactions(profile.id),
        fetchVolunteerApplications(profile.id),
        fetchPendingHours(profile.id),
        fetchOpportunities(profile.id),
        fetchCauses(profile.id),
        getCharityFiatForwardingGrants(profile.id),
      ]);

      if (!isMountedRef.current) return;
      setTransactions(formattedTransactions);
      setPendingApplications(applicationsList);
      setPendingHours(formattedHours);
      setOpportunities(opportunitiesList);
      setCauses(causesList);
      setFiatForwardingGrants(forwardingGrantsList);

      Logger.info("Successfully fetched all charity data");
    } catch (err) {
      if (!isMountedRef.current) return;
      const errorMessage = err instanceof Error ? err.message : String(err);
      const errorStack = err instanceof Error ? err.stack : "";

      Logger.error("Error fetching charity data:", {
        error: errorMessage,
        stack: errorStack,
        state: { profileId: profile?.id },
      });

      setError(true);
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [
    profile?.id,
    fetchBasicStats,
    calculateStats,
    fetchTransactions,
    fetchVolunteerApplications,
    fetchPendingHours,
    fetchOpportunities,
    fetchCauses,
  ]);

  useEffect(() => {
    if (profile?.id) {
      fetchCharityData();
    }
  }, [profile?.id, fetchCharityData]);

  const handleRetry = useCallback(() => {
    setError(false);
    fetchCharityData();
  }, [fetchCharityData]);

  const lastRefreshTime = useRef<number>(0);

  const handleRefresh = useCallback(() => {
    const now = Date.now();
    if (now - lastRefreshTime.current < 3000) {
      return;
    }
    lastRefreshTime.current = now;
    fetchCharityData();
  }, [fetchCharityData]);

  // Last updated timestamp
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  useEffect(() => {
    if (!loading && !error) {
      setLastUpdated(new Date());
    }
  }, [loading, error]);

  const handleTabChange = useCallback((tab: TabKey) => {
    setActiveTab(tab);
  }, []);

  const handleTransactionsTab = useCallback(
    () => setActiveTab("transactions"),
    [],
  );
  const handleHoursTab = useCallback(() => setActiveTab("hours"), []);

  const handleShowExportModal = useCallback(() => {
    setShowExportModal(true);
  }, []);

  const handleSort = useCallback(
    (key: "date" | "type" | "status" | "organization") => {
      setSortConfig((prevConfig) => ({
        key,
        direction:
          prevConfig.key === key && prevConfig.direction === "asc"
            ? "desc"
            : "asc",
      }));
    },
    [],
  );

  // Modal close handlers
  const handleCloseExportModal = useCallback(
    () => setShowExportModal(false),
    [],
  );

  const handleOpenWalletModal = useCallback(() => setShowWalletModal(true), []);
  const handleCloseWalletModal = useCallback(
    () => setShowWalletModal(false),
    [],
  );

  // Linking a personal wallet to the user account does NOT automatically set
  // the charity's official receiving wallet — that flow now requires a signed
  // attestation + email confirmation. See DesignatedWalletCard on the
  // Organization tab. The legacy auto-write was a security bug.
  const handleWalletLinked = useCallback(() => {
    // intentional no-op
  }, []);

  const handleOnboardingNavigate = useCallback((tab: string) => {
    const validTabs: TabKey[] = [
      "transactions",
      "hours",
      "applications",
      "opportunities",
      "causes",
      "impact",
      "organization",
    ];
    if (validTabs.includes(tab as TabKey)) {
      setActiveTab(tab as TabKey);
      if (tab === "organization") {
        // Wait for the tab panel to mount before scrolling.
        requestAnimationFrame(() => {
          document
            .getElementById("organization-profile")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    }
  }, []);

  // Cause handlers
  const handleEditCause = useCallback(
    (causeId: string) => {
      navigate(`/charity-portal/edit-cause/${causeId}`);
    },
    [navigate],
  );

  const handleRequestDeleteCause = useCallback((causeId: string) => {
    setDeleteConfirm({ type: "cause", id: causeId });
  }, []);

  // Opportunity handlers
  const handleEditOpportunity = useCallback(
    (opportunityId: string) => {
      navigate(`/charity-portal/edit-opportunity/${opportunityId}`);
    },
    [navigate],
  );

  const handleRequestDeleteOpportunity = useCallback(
    (opportunityId: string) => {
      setDeleteConfirm({ type: "opportunity", id: opportunityId });
    },
    [],
  );

  // Shared delete confirm/cancel
  const handleConfirmDelete = useCallback(async () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.type === "cause") {
      const { error } = await supabase
        .from("causes")
        .delete()
        .eq("id", deleteConfirm.id);
      if (!error) {
        setCauses((prev) => prev.filter((c) => c.id !== deleteConfirm.id));
      }
    } else {
      const { error } = await supabase
        .from("volunteer_opportunities")
        .delete()
        .eq("id", deleteConfirm.id);
      if (!error) {
        setOpportunities((prev) =>
          prev.filter((o) => o.id !== deleteConfirm.id),
        );
      }
    }
    setDeleteConfirm(null);
  }, [deleteConfirm]);

  const handleCancelDelete = useCallback(() => {
    setDeleteConfirm(null);
  }, []);

  // Application handlers
  const handleAcceptApplication = useCallback(
    async (applicationId: string) => {
      try {
        setProcessingApplicationId(applicationId);
        const { error: updateError } = await supabase
          .from("volunteer_applications")
          .update({
            status: "approved",
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId);

        if (updateError) {
          Logger.error("Failed to approve volunteer application", {
            error: updateError,
            applicationId,
          });
          showToast(
            "error",
            t(
              "volunteer.applicationApproveError",
              "Failed to approve volunteer application.",
            ),
          );
          return;
        }

        setPendingApplications((prev) =>
          prev.filter((app) => app.id !== applicationId),
        );
        showToast(
          "success",
          t("volunteer.applicationApproved", "Volunteer application approved."),
        );
      } finally {
        setProcessingApplicationId(null);
      }
    },
    [showToast, t],
  );

  const handleRejectApplication = useCallback(
    async (applicationId: string) => {
      try {
        setProcessingApplicationId(applicationId);
        const { error: updateError } = await supabase
          .from("volunteer_applications")
          .update({
            status: "rejected",
            updated_at: new Date().toISOString(),
          })
          .eq("id", applicationId);

        if (updateError) {
          Logger.error("Failed to reject volunteer application", {
            error: updateError,
            applicationId,
          });
          showToast(
            "error",
            t(
              "volunteer.applicationRejectError",
              "Failed to reject volunteer application.",
            ),
          );
          return;
        }

        setPendingApplications((prev) =>
          prev.filter((app) => app.id !== applicationId),
        );
        showToast(
          "success",
          t("volunteer.applicationRejected", "Volunteer application rejected."),
        );
      } finally {
        setProcessingApplicationId(null);
      }
    },
    [showToast, t],
  );

  // Hours handlers
  const handleVerifyHours = useCallback(
    async (hoursId: string) => {
      const { error: updateError } = await supabase
        .from("volunteer_hours")
        .update({ status: "approved" })
        .eq("id", hoursId);
      if (updateError) {
        Logger.error("Failed to verify volunteer hours", {
          error: updateError,
          hoursId,
        });
        showToast(
          "error",
          t("volunteer.hoursVerifyError", "Failed to verify volunteer hours."),
        );
        return;
      }
      setPendingHours((prev) => prev?.filter((h) => h.id !== hoursId) ?? null);
      showToast(
        "success",
        t("volunteer.hoursVerifiedToast", "Volunteer hours verified."),
      );
    },
    [showToast, t],
  );

  const handleRejectHours = useCallback(
    async (hoursId: string) => {
      const { error: updateError } = await supabase
        .from("volunteer_hours")
        .update({ status: "rejected" })
        .eq("id", hoursId);
      if (updateError) {
        Logger.error("Failed to reject volunteer hours", {
          error: updateError,
          hoursId,
        });
        showToast(
          "error",
          t("volunteer.hoursRejectError", "Failed to reject volunteer hours."),
        );
        return;
      }
      setPendingHours((prev) => prev?.filter((h) => h.id !== hoursId) ?? null);
      showToast(
        "success",
        t("volunteer.hoursRejectedToast", "Volunteer hours rejected."),
      );
    },
    [showToast, t],
  );

  const handleExportHours = useCallback(() => {
    if (!pendingHours) return;
    /**
     * Quote a CSV cell and neutralise spreadsheet formula prefixes.
     * @param val - Cell text
     * @returns Escaped cell
     */
    const escapeCell = (val: string): string => {
      const safe = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = "Volunteer,Hours,Date,Description";
    const rows = pendingHours.map(
      (h) =>
        `${escapeCell(h.volunteerName)},${h.hours},${escapeCell(h.date_performed)},${escapeCell(h.description)}`,
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = blobUrl;
    anchor.download = "volunteer-hours.csv";
    anchor.click();
    URL.revokeObjectURL(blobUrl);
  }, [pendingHours]);

  if (!user) {
    return <Navigate to="/login?type=charity" />;
  }

  if (profileLoading || loading || !metaReady) {
    return <CharityPortalSkeleton />;
  }

  if (error) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-status-danger/10 p-4 rounded-md text-status-danger">
          {t(
            "charity.portal.loadError",
            "Failed to load charity data. Please try again.",
          )}
          <Button onClick={handleRetry} variant="secondary" className="mt-4">
            {t("common.retry", "Retry")}
          </Button>
        </div>
      </div>
    );
  }

  // Redirect donor users to give dashboard
  if (userType !== "charity") {
    return <Navigate to="/give-dashboard" />;
  }

  // Get pending counts for tab badges
  const pendingApplicationsCount = pendingApplications.length;
  const pendingHoursCount = pendingHours?.length;

  return (
    <main className="min-h-screen bg-surface-base">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page Header */}
        <CharityPortalHeader
          displayName={charityOrgName ?? profile?.display_name}
          logoUrl={charityLogoUrl}
          showActions={!isRestricted}
          t={t}
        />

        {/* Verification status banner for pending/rejected/suspended charities */}
        {verification && (
          <VerificationBanner
            status={verification.status}
            reviewNotes={verification.reviewNotes}
          />
        )}

        {/* Wallet setup banner when no receiving wallet is configured */}
        {showWalletBanner && (
          <CharityWalletBanner onOpen={handleOpenWalletModal} />
        )}

        {/* Stats Row with Last Updated */}
        <OverviewHeader
          lastUpdatedText={lastUpdated ? formatLastUpdated(lastUpdated, t) : ""}
          onRefresh={handleRefresh}
          t={t}
        />

        {/* Wallet indicator when wallet is configured */}
        {typeof charityWalletAddress === "string" && (
          <div className="flex items-center gap-2 mb-4 text-xs text-accent-base">
            <Wallet className="h-3.5 w-3.5" />
            <span>
              {t(
                "charity.portal.receivingWallet",
                "Receiving wallet: {{address}}",
                {
                  address: `${charityWalletAddress.slice(0, 6)}…${charityWalletAddress.slice(-4)}`,
                },
              )}
            </span>
          </div>
        )}

        {/* Enhanced Metrics Grid */}
        <StatsCards
          stats={charityStats}
          onTransactionsClick={handleTransactionsTab}
          onVolunteersClick={handleHoursTab}
        />

        {/* Onboarding checklist for newly approved charities */}
        {showChecklist && profile?.id && (
          <CharityOnboardingChecklist
            profileId={profile.id}
            onNavigateTab={handleOnboardingNavigate}
            logoUrl={charityLogoUrl}
            bannerImageUrl={charityBannerImageUrl}
            initialState={onboardingState}
            onDismiss={dismissChecklist}
          />
        )}

        {/* Quick-nav search */}
        <DashboardSearch t={t} />

        {/* Tab Navigation */}
        <CharityTabNav
          tabs={[
            {
              key: "transactions",
              labelKey: "charity.transactions",
              labelDefault: "Transactions",
            },
            {
              key: "hours",
              labelKey: "volunteer.hoursVerification",
              labelDefault: "Hours",
              badge: pendingHoursCount,
            },
            {
              key: "applications",
              labelKey: "charity.applications",
              labelDefault: "Applications",
              badge: pendingApplicationsCount,
            },
            {
              key: "opportunities",
              labelKey: "volunteer.opportunities",
              labelDefault: "Opportunities",
            },
            {
              key: "causes",
              labelKey: "cause.causes",
              labelDefault: "Causes",
            },
            {
              key: "impact",
              labelKey: "impact.profile",
              labelDefault: "Impact Profile",
            },
            {
              key: "organization",
              labelKey: "organization.settings",
              labelDefault: "Organization",
            },
          ]}
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />

        {/* Active tab content */}
        <CharityTabPanel
          activeTab={activeTab}
          profileId={profile?.id}
          transactions={transactions}
          sortConfig={sortConfig}
          onSort={handleSort}
          onShowExportModal={handleShowExportModal}
          pendingHours={pendingHours}
          onVerifyHours={handleVerifyHours}
          onRejectHours={handleRejectHours}
          onExportHours={handleExportHours}
          pendingApplications={pendingApplications}
          onAcceptApplication={handleAcceptApplication}
          onRejectApplication={handleRejectApplication}
          processingApplicationId={processingApplicationId}
          opportunities={opportunities}
          onEditOpportunity={handleEditOpportunity}
          onDeleteOpportunity={handleRequestDeleteOpportunity}
          causes={causes}
          onEditCause={handleEditCause}
          onDeleteCause={handleRequestDeleteCause}
          onLogoUploaded={handleLogoUploaded}
          onBannerUploaded={handleBannerUploaded}
        />

        {activeTab === "transactions" && (
          <div className="mt-6">
            <CharityFiatDisbursementsCard grants={fiatForwardingGrants} />
          </div>
        )}

        {/* Export Modal */}
        {showExportModal && (
          <DonationExportModal
            donations={transactions}
            onClose={handleCloseExportModal}
          />
        )}

        {/* Wallet Link Modal */}
        {showWalletModal && (
          <WalletLinkModal
            isOpen={showWalletModal}
            onClose={handleCloseWalletModal}
            onLinked={handleWalletLinked}
          />
        )}

        {/* Delete Confirmation Modal */}
        {deleteConfirm !== null && (
          <ConfirmDeleteModal
            type={deleteConfirm.type}
            onConfirm={handleConfirmDelete}
            onCancel={handleCancelDelete}
          />
        )}
      </div>
    </main>
  );
};

export default CharityPortal;
