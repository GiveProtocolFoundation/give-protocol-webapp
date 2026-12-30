// Mock barrel for src/pages/charity-portal/components
// Provides simple stubs with data-testid attributes matching CharityPortal.test.tsx expectations.
/** Mock ApplicationsTab stub */
export const ApplicationsTab = () => (
  <div data-testid="applications-tab">Applications</div>
);

/** Mock CausesTab stub */
export const CausesTab = () => <div data-testid="causes-tab">Causes</div>;

/** Mock HoursVerificationTab stub; data-pending is "null" when hours did not load */
export const HoursVerificationTab = ({ pendingHours }) => (
  <div
    data-testid="hours-tab"
    data-pending={String(pendingHours?.length ?? null)}
  >
    Hours
  </div>
);

/** Mock ImpactProfileTab stub */
export const ImpactProfileTab = () => (
  <div data-testid="impact-profile-tab">Impact Profile</div>
);

/** Mock OpportunitiesTab stub */
export const OpportunitiesTab = () => (
  <div data-testid="opportunities-tab">Opportunities</div>
);

/** Mock OrganizationProfileTab stub */
export const OrganizationProfileTab = () => (
  <div data-testid="org-profile-tab">Org Profile</div>
);

/** Mock StatsCards stub; a value is "null" when it did not load */
export const StatsCards = ({ stats }) => (
  <div
    data-testid="stats-cards"
    data-hours={String(stats.volunteerHours)}
    data-volunteers={String(stats.activeVolunteers)}
  >
    Stats
  </div>
);

/** Mock TransactionsTab stub */
export const TransactionsTab = ({ transactions = [] }) => (
  <div
    data-testid="transactions-tab"
    data-gifts={transactions
      .map((gift) => `${gift.amount} ${gift.cryptoType} = $${gift.fiatValue}`)
      .join(", ")}
  >
    Transactions
  </div>
);
