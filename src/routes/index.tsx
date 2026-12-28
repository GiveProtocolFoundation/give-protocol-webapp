import { Suspense, lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { RouteTransition } from "./RouteTransition";
import { ProtectedRoute } from "./ProtectedRoute";
import { LoadingFallback } from "./LoadingFallback";

// Eagerly load critical routes (SSR needs these in the initial bundle to avoid Suspense fallback rendering)
import Register from "@/pages/Register";
import Auth from "@/pages/Auth";

// Eagerly load static content pages — SSR renders Suspense fallback for lazy() components,
// causing hydration mismatches that can leave content empty (GIV-988)
import FAQ from "@/pages/FAQ";
import Legal from "@/pages/Legal";
import Privacy from "@/pages/Privacy";
import About from "@/pages/About";
import Governance from "@/pages/Governance";
import { MONTHLY_GIFT_PATH } from "@/utils/monthlyGiftToken";
import { ENV } from "@/config/env";
import {
  IS_PRIVATE_GIVING_DEV_PREVIEW,
  PRIVATE_GIVING_PATH,
} from "@/lib/privateGiving/constants";

// Lazy load unified auth routes
const AuthCallback = lazy(() => import("@/pages/AuthCallback"));
const RegistrationSuccess = lazy(() => import("@/pages/RegistrationSuccess"));
const ResetPassword = lazy(() => import("@/pages/ResetPassword"));
const Team = lazy(() => import("@/pages/Team"));

// Lazy load other routes
const Home = lazy(() => import("@/pages/Home"));
const AppDashboard = lazy(() => import("@/pages/AppDashboard"));

const SentryTest = lazy(() => import("@/pages/SentryTest"));
const GlobalWaterFoundation = lazy(
  () => import("@/pages/charities/GlobalWaterFoundation"),
);
const EducationForAll = lazy(() => import("@/pages/charities/EducationForAll"));
const ClimateActionNow = lazy(
  () => import("@/pages/charities/ClimateActionNow"),
);
const CharityProfilePage = lazy(() => import("@/pages/CharityProfilePage"));
const ClaimCharity = lazy(() => import("@/pages/ClaimCharity"));
const EnvironmentPortfolioDetail = lazy(
  () => import("@/pages/portfolio/EnvironmentPortfolioDetail"),
);
const EducationPortfolioDetail = lazy(
  () => import("@/pages/portfolio/EducationPortfolioDetail"),
);
const PovertyPortfolioDetail = lazy(
  () => import("@/pages/portfolio/PovertyPortfolioDetail"),
);
const PortfolioFundDetail = lazy(() => import("@/pages/PortfolioFundDetail"));
const ContributionTracker = lazy(() => import("@/pages/ContributionTracker"));
const VolunteerOpportunities = lazy(
  () => import("@/pages/VolunteerOpportunities"),
);
const VolunteerOpportunityDetail = lazy(
  () => import("@/pages/VolunteerOpportunityDetail"),
);
const GiveDashboard = lazy(() => import("@/pages/GiveDashboard"));
const PendingClaimGate = lazy(
  () => import("@/components/charity/PendingClaimGate"),
);
const CharityPortal = lazy(() => import("@/pages/CharityPortal"));
const CreateOpportunity = lazy(
  () => import("@/pages/charity/CreateOpportunity"),
);
const EditOpportunity = lazy(() => import("@/pages/charity/EditOpportunity"));
const CreateCause = lazy(() => import("@/pages/charity/CreateCause"));
const ConfirmWalletDesignation = lazy(
  () => import("@/pages/charity/ConfirmWalletDesignation"),
);
const ContactChangeLink = lazy(
  () => import("@/pages/charity/ContactChangeLink"),
);
const CancelWalletChange = lazy(
  () => import("@/pages/charity/CancelWalletChange"),
);
const NotFound = lazy(() => import("@/pages/NotFound"));
const VerifyContribution = lazy(
  () => import("@/pages/volunteer/VerifyContribution"),
);
const MonthlyGiftPage = lazy(() => import("@/pages/MonthlyGiftPage"));
const ScheduledDonationsPage = lazy(
  () => import("@/pages/donor/ScheduledDonationsPage"),
);
const PrivateGivingPage = lazy(() => import("@/pages/donor/PrivateGivingPage"));
const Documentation = lazy(() => import("@/pages/Documentation"));
const DashboardSettings = lazy(() => import("@/pages/DashboardSettings"));

// Admin routes
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const AdminCharityManagement = lazy(
  () => import("@/pages/admin/AdminCharityManagement"),
);
const AdminDonorManagement = lazy(
  () => import("@/pages/admin/AdminDonorManagement"),
);
const AdminDonationMonitoring = lazy(
  () => import("@/pages/admin/AdminDonationMonitoring"),
);
const CharityRegistration = lazy(
  () => import("@/pages/admin/CharityRegistration"),
);
const CharityDiagnostics = lazy(
  () => import("@/pages/admin/CharityDiagnostics"),
);
const TokenManagement = lazy(() => import("@/pages/admin/TokenManagement"));
const ImpactMetricsAdmin = lazy(
  () => import("@/pages/admin/ImpactMetricsAdmin"),
);
const AdminVolunteerValidation = lazy(
  () => import("@/pages/admin/AdminVolunteerValidation"),
);
const AdminPlatformConfig = lazy(
  () => import("@/pages/admin/AdminPlatformConfig"),
);
const AdminContentModeration = lazy(
  () => import("@/pages/admin/AdminContentModeration"),
);
const AdminReports = lazy(() => import("@/pages/admin/AdminReports"));
const AdminPortfolioFunds = lazy(
  () => import("@/pages/admin/AdminPortfolioFunds"),
);
const AdminPlatformNews = lazy(() => import("@/pages/admin/AdminPlatformNews"));
const AdminFiatForwarding = lazy(
  () => import("@/pages/admin/AdminFiatForwarding"),
);
const AdminFeeSettings = lazy(() => import("@/pages/admin/AdminFeeSettings"));
const AdminCharityRequests = lazy(
  () => import("@/pages/admin/AdminCharityRequests"),
);
const _SimpleTokenCheck = lazy(() => import("@/pages/admin/SimpleTokenCheck"));

// Lazy load cause pages
const CleanWaterInitiative = lazy(
  () => import("@/pages/causes/CleanWaterInitiative"),
);
const EducationAccessProgram = lazy(
  () => import("@/pages/causes/EducationAccessProgram"),
);
const ReforestationProject = lazy(
  () => import("@/pages/causes/ReforestationProject"),
);
const CauseDetail = lazy(() => import("@/pages/causes/CauseDetail"));

/**
 * Prefetches the lazy chunks for the static info pages once the browser is
 * idle, so navigating to FAQ/Legal/Privacy/About from the footer or navbar
 * renders without a chunk-fetch delay (GIV-988).
 */
const prefetchStaticPageChunks = (): void => {
  /**
   * Best-effort prefetch of a single lazy route chunk.
   * @param loader - Dynamic-import loader for the chunk to prefetch.
   * @returns Nothing; prefetch failures are swallowed and retried on navigation.
   */
  const prefetchChunk = (loader: () => Promise<unknown>): void => {
    loader().catch(() => {
      // Best-effort prefetch: on failure, the route-level lazy import
      // simply retries when the user navigates to the page.
    });
  };
  prefetchChunk(() => import("@/pages/FAQ"));
  prefetchChunk(() => import("@/pages/Legal"));
  prefetchChunk(() => import("@/pages/Privacy"));
  prefetchChunk(() => import("@/pages/About"));
};

if (typeof window !== "undefined") {
  const scheduleIdle =
    typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback
      : (callback: () => void) => window.setTimeout(callback, 1500);
  scheduleIdle(() => prefetchStaticPageChunks());
}

/**
 * Main application routing component that defines all routes and navigation.
 * Handles lazy loading, route protection, and transitions between pages.
 *
 * @function AppRoutes
 * @returns {JSX.Element} The complete application routing structure
 * @example
 * ```typescript
 * // Used in App.tsx as the main router
 * function App() {
 *   return (
 *     <BrowserRouter>
 *       <Layout>
 *         <AppRoutes />
 *       </Layout>
 *     </BrowserRouter>
 *   );
 * }
 * ```
 */
export function AppRoutes() {
  const { user: _user } = useAuth(); // Prefixed as unused

  return (
    <Suspense fallback={<LoadingFallback />}>
      <Routes>
        <Route
          path="/"
          element={
            <RouteTransition>
              <Home />
            </RouteTransition>
          }
        />

        {/* Admin Routes */}
        <Route
          path="/admin/charity-registration"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <CharityRegistration />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/charity-diagnostics"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <CharityDiagnostics />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/token-management"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <TokenManagement />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/charities"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminCharityManagement />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/charity-requests"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminCharityRequests />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/donors"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminDonorManagement />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/donations"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminDonationMonitoring />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/impact-metrics"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <ImpactMetricsAdmin />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/volunteer-validation"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminVolunteerValidation />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/settings"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminPlatformConfig />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/content-moderation"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminContentModeration />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/reports"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminReports />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/portfolio-funds"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminPortfolioFunds />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/platform-news"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminPlatformNews />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/fiat-forwarding"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminFiatForwarding />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/fee-settings"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminFeeSettings />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/*"
          element={
            <ProtectedRoute requiredRoles={["admin"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <AdminDashboard />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />

        {/* Cause Routes */}
        <Route
          path="/causes"
          element={<Navigate to="/browse?tab=causes" replace />}
        />
        <Route
          path="/causes/clean-water-initiative"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <CleanWaterInitiative />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/causes/education-access-program"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <EducationAccessProgram />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/causes/reforestation-project"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ReforestationProject />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/causes/:id"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <CauseDetail />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Charity Routes */}
        <Route
          path="/charity/global-water-foundation"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <GlobalWaterFoundation />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/charity/education-for-all"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <EducationForAll />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/charity/climate-action-now"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ClimateActionNow />
              </Suspense>
            </RouteTransition>
          }
        />

        <Route
          path="/charity/:ein"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <CharityProfilePage />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/claim/:ein"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ClaimCharity />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Portfolio Routes */}
        <Route
          path="/portfolio/environmental"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <EnvironmentPortfolioDetail />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/portfolio/education"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <EducationPortfolioDetail />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/portfolio/poverty"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <PovertyPortfolioDetail />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/portfolio/poverty-relief"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <PovertyPortfolioDetail />
              </Suspense>
            </RouteTransition>
          }
        />
        {/* Admin-curated portfolio funds loaded from Supabase by id.
            Declared after the legacy static routes above, which keep priority. */}
        <Route
          path="/portfolio/:id"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <PortfolioFundDetail />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Volunteer Verification Routes */}
        <Route
          path="/verify/:hash"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <VerifyContribution />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Charity Management Routes */}
        <Route
          path="/charity-portal/create-opportunity"
          element={
            <ProtectedRoute requiredRoles={["charity"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <CreateOpportunity />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/charity-portal/edit-opportunity/:id"
          element={
            <ProtectedRoute requiredRoles={["charity"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <EditOpportunity />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/charity-portal/create-cause"
          element={
            <ProtectedRoute requiredRoles={["charity"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <CreateCause />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        {/*
          Public route (no auth) — landing page for the wallet-designation
          confirmation magic-link emailed to the charity's authorized signer.
        */}
        <Route
          path="/charity-portal/confirm-wallet"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ConfirmWalletDesignation />
              </Suspense>
            </RouteTransition>
          }
        />
        {/* Public route — landing page for the cancel-pending-change magic link. */}
        <Route
          path="/charity-portal/cancel-wallet-change"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <CancelWalletChange />
              </Suspense>
            </RouteTransition>
          }
        />
        {/* Public routes — links in the emails about a change of contact. */}
        <Route
          path="/charity-portal/confirm-contact-change"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ContactChangeLink action="confirm" />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/charity-portal/cancel-contact-change"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ContactChangeLink action="cancel" />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Links in monthly gift emails; no account needed */}
        <Route
          path={MONTHLY_GIFT_PATH}
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <MonthlyGiftPage />
              </Suspense>
            </RouteTransition>
          }
        />

        {/* Donor Routes */}
        <Route
          path="/scheduled-donations"
          element={
            <ProtectedRoute requiredRoles={["donor"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <ScheduledDonationsPage />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />

        {ENV.ENABLE_PRIVATE_GIVING_RECORDS && (
          <Route
            path={PRIVATE_GIVING_PATH}
            element={
              IS_PRIVATE_GIVING_DEV_PREVIEW ? (
                <RouteTransition>
                  <Suspense fallback={<LoadingFallback />}>
                    <PrivateGivingPage />
                  </Suspense>
                </RouteTransition>
              ) : (
                <ProtectedRoute requiredRoles={["donor"]}>
                  <RouteTransition>
                    <Suspense fallback={<LoadingFallback />}>
                      <PrivateGivingPage />
                    </Suspense>
                  </RouteTransition>
                </ProtectedRoute>
              )
            }
          />
        )}

        {/* Settings */}
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <DashboardSettings />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />

        {/* Other Routes */}
        <Route
          path="/privacy"
          element={
            <RouteTransition>
              <Privacy />
            </RouteTransition>
          }
        />
        <Route
          path="/sentry-test"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <SentryTest />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/browse"
          element={
            <RouteTransition>
              <AppDashboard />
            </RouteTransition>
          }
        />
        <Route
          path="/give-dashboard/*"
          element={
            <ProtectedRoute requiredRoles={["donor"]} promptWallet>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <GiveDashboard />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/donor-portal"
          element={
            <ProtectedRoute requiredRoles={["donor"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <Navigate to="/give-dashboard" replace />
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route
          path="/charity-portal/*"
          element={
            <ProtectedRoute requiredRoles={["charity"]}>
              <RouteTransition>
                <Suspense fallback={<LoadingFallback />}>
                  <PendingClaimGate>
                    <CharityPortal />
                  </PendingClaimGate>
                </Suspense>
              </RouteTransition>
            </ProtectedRoute>
          }
        />
        <Route path="/app" element={<Navigate to="/browse" replace />} />
        <Route
          path="/opportunities"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <VolunteerOpportunities />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/opportunities/:id"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <VolunteerOpportunityDetail />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/contributions"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ContributionTracker />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/governance"
          element={
            <RouteTransition>
              <Governance />
            </RouteTransition>
          }
        />
        <Route
          path="/about"
          element={
            <RouteTransition>
              <About />
            </RouteTransition>
          }
        />
        <Route
          path="/team"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <Team />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/faq"
          element={
            <RouteTransition>
              <FAQ />
            </RouteTransition>
          }
        />
        <Route
          path="/docs"
          element={<Navigate to="/documentation" replace />}
        />
        <Route
          path="/documentation"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <Documentation />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/legal"
          element={
            <RouteTransition>
              <Legal />
            </RouteTransition>
          }
        />
        <Route path="/terms" element={<Navigate to="/legal" replace />} />
        {/* Unified auth routes */}
        <Route path="/auth" element={<Auth />} />
        <Route path="/auth/signup" element={<Register />} />
        <Route
          path="/auth/callback"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <AuthCallback />
              </Suspense>
            </RouteTransition>
          }
        />
        {/* Target of every emailed verification link built by send-email-hook. */}
        <Route
          path="/auth/confirm"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <AuthCallback />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/auth/registration-success"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <RegistrationSuccess />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/auth/reset-password"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <ResetPassword />
              </Suspense>
            </RouteTransition>
          }
        />
        <Route
          path="/auth/charity"
          element={<Navigate to="/auth/signup?type=charity" replace />}
        />

        {/* Legacy auth redirects */}
        <Route path="/login" element={<Navigate to="/auth" replace />} />
        <Route
          path="/register"
          element={<Navigate to="/auth/signup" replace />}
        />
        <Route
          path="*"
          element={
            <RouteTransition>
              <Suspense fallback={<LoadingFallback />}>
                <NotFound />
              </Suspense>
            </RouteTransition>
          }
        />
      </Routes>
    </Suspense>
  );
}
