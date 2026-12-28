import { webcrypto } from "node:crypto";
import { TextEncoder, TextDecoder } from "node:util";
import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  jest,
} from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { GiveDashboard } from "../GiveDashboard";
import {
  createMockAuth,
  createMockWeb3,
  createMockTranslation,
} from "@/test-utils/mockSetup";
import { useAuth } from "@/contexts/AuthContext";
import { useWeb3 } from "@/contexts/Web3Context";
import { useTranslation } from "@/hooks/useTranslation";
import {
  useUserContributionStats,
  useUnifiedContributions,
} from "@/hooks/useContributionStats";
import { resetMockState, setMockResult } from "@/lib/supabase";
import { clearAllVaultKeys } from "@/lib/privateGiving/keyStore";
import {
  createVault,
  saveRecord,
} from "@/lib/privateGiving/privateGivingService";
import { generateRecoveryCode } from "@/lib/privateGiving/recoveryCode";
import type {
  EncryptedRecordRow,
  PrivateGivingRepository,
  VaultRow,
} from "@/lib/privateGiving/vaultRepository";
import { useProfile } from "@/hooks/useProfile";
import { ENV } from "@/config/env";

const mockUseAuth = jest.mocked(useAuth);
const mockUseWeb3 = jest.mocked(useWeb3);
const mockUseTranslation = jest.mocked(useTranslation);
const mockUseProfile = jest.mocked(useProfile);
const mockUseUserContributionStats = jest.mocked(useUserContributionStats);
const mockUseUnifiedContributions = jest.mocked(useUnifiedContributions);

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}
if (typeof globalThis.TextEncoder === "undefined") {
  Object.defineProperty(globalThis, "TextEncoder", {
    value: TextEncoder,
    configurable: true,
  });
}
if (typeof globalThis.TextDecoder === "undefined") {
  Object.defineProperty(globalThis, "TextDecoder", {
    value: TextDecoder,
    configurable: true,
  });
}

const USER_ID = "11111111-1111-4111-8111-111111111111";

// Profile, CurrencyDisplay, DonationExportModal, and ContributionStats are mapped via jest.config.mjs

/**
 * Create an in-memory seeding repository to seal real HPKE ciphertexts for Supabase mock tables
 * @returns Seeding repository and captured vault/record rows
 */
function createSeedRepository(): {
  repo: PrivateGivingRepository;
  getVaultRow: () => VaultRow | null;
  records: EncryptedRecordRow[];
} {
  let vaultRow: VaultRow | null = null;
  const records: EncryptedRecordRow[] = [];

  const repo: PrivateGivingRepository = {
    getVault() {
      return Promise.resolve(vaultRow);
    },
    createVault(row) {
      const now = new Date().toISOString();
      vaultRow = {
        ...row,
        last_backup_at: null,
        created_at: now,
        updated_at: now,
      };
      return Promise.resolve(vaultRow);
    },
    setLocale() {
      return Promise.resolve();
    },
    markBackedUp() {
      return Promise.resolve();
    },
    resetVault() {
      return Promise.resolve(2);
    },
    deleteAll() {
      return Promise.resolve();
    },
    listRecords() {
      return Promise.resolve(records);
    },
    insertRecords(rows) {
      const now = new Date().toISOString();
      for (const row of rows) {
        records.push({
          ...row,
          created_at: row.created_at ?? now,
          updated_at: now,
        });
      }
      return Promise.resolve();
    },
    updateRecord(row) {
      const now = new Date().toISOString();
      return Promise.resolve({ ...row, created_at: now, updated_at: now });
    },
    deleteRecord() {
      return Promise.resolve();
    },
  };

  return {
    repo,
    getVaultRow: () => vaultRow,
    records,
  };
}

describe("GiveDashboard unified contributions with Private Giving Records", () => {
  const mutableEnv = ENV as Record<string, unknown>;

  beforeEach(async () => {
    jest.clearAllMocks();
    localStorage.clear();
    await clearAllVaultKeys();
    resetMockState();
    mutableEnv.ENABLE_PRIVATE_GIVING_RECORDS = true;

    mockUseAuth.mockReturnValue(
      createMockAuth({
        user: { id: USER_ID, email: "donor@example.com" },
        userType: "donor",
      }),
    );
    mockUseWeb3.mockReturnValue(createMockWeb3({ isConnected: false }));
    mockUseTranslation.mockReturnValue(createMockTranslation());
    mockUseProfile.mockReturnValue({
      profile: {
        id: "profile-1",
        user_id: USER_ID,
        type: "donor",
        created_at: "",
      },
      loading: false,
      error: null,
    } as never);
    mockUseUserContributionStats.mockReturnValue({
      data: {
        userId: USER_ID,
        totalDonated: 200,
        donationCount: 1,
        totalFiatDonated: 50,
        fiatDonationCount: 1,
        formalVolunteerHours: 0,
        selfReportedHours: {
          validated: 0,
          pending: 0,
          unvalidated: 0,
          total: 0,
        },
        totalVolunteerHours: 0,
        skillsEndorsed: 0,
        organizationsHelped: 1,
      },
      isLoading: false,
    } as never);
    mockUseUnifiedContributions.mockReturnValue({
      data: [
        {
          id: "gp-1",
          type: "donation",
          userId: USER_ID,
          date: "2026-04-01T12:00:00Z",
          organizationName: "Attested Ocean Charity",
          amount: 200,
          amountUsd: 200,
          status: "completed",
          createdAt: "2026-04-01T12:00:00Z",
        },
      ],
      isLoading: false,
    } as never);
  });

  afterEach(async () => {
    mutableEnv.ENABLE_PRIVATE_GIVING_RECORDS = false;
    await clearAllVaultKeys();
  });

  it("renders Option B Private Records header link, decrypts and merges unlocked private records into Contributions without changing Total Donations, and exports the selected breakdown", async () => {
    const seed = createSeedRepository();
    const { key } = await createVault(
      seed.repo,
      USER_ID,
      generateRecoveryCode(),
      "en",
      1000,
    );
    await saveRecord(seed.repo, key, {
      schema_version: 1,
      charity_name: "Outside Shelter",
      charity_country: "US",
      amount_minor: 9500,
      currency: "USD",
      donated_at: "2026-08-10",
    });

    setMockResult("donor_vaults", { data: seed.getVaultRow(), error: null });
    setMockResult("external_giving_records", {
      data: seed.records,
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/give-dashboard"]}>
        <GiveDashboard />
      </MemoryRouter>,
    );

    // Option B header link is present
    const headerLink = screen.getByRole("link", { name: "Private Records" });
    expect(headerLink).toHaveAttribute(
      "href",
      "/give-dashboard/private-records",
    );

    // Both Give Protocol and decrypted Private Record rows appear in the unified table
    expect(await screen.findByText("Outside Shelter")).toBeInTheDocument();
    expect(screen.getByText("Attested Ocean Charity")).toBeInTheDocument();
    expect(screen.getByText("Self-recorded")).toBeInTheDocument();

    // Total Donations KPI remains strictly Give Protocol ($200 + $50 = $250)
    const currencyNodes = screen.getAllByTestId("currency-display");
    expect(currencyNodes[0]).toHaveTextContent("250");

    // Export modal receives all 2 items with full (all-dates) default range
    fireEvent.click(screen.getByText("contributions.export"));
    const exportModal = screen.getByTestId("export-modal");
    expect(exportModal).toHaveAttribute("data-count", "2");
    expect(exportModal).toHaveAttribute("data-start", "");
    expect(exportModal).toHaveAttribute("data-end", "");

    // Filter to Private Records only -> Give Protocol row hides and export count updates to 1
    const typeSelect = screen.getByLabelText("Filter by type");
    fireEvent.change(typeSelect, { target: { value: "Private Record" } });
    expect(
      screen.queryByText("Attested Ocean Charity"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Outside Shelter")).toBeInTheDocument();
    expect(screen.getByTestId("export-modal")).toHaveAttribute(
      "data-count",
      "1",
    );

    // Filter to Give Protocol Contributions only -> Private Record hides
    fireEvent.change(typeSelect, { target: { value: "give_protocol" } });
    expect(screen.getByText("Attested Ocean Charity")).toBeInTheDocument();
    expect(screen.queryByText("Outside Shelter")).not.toBeInTheDocument();
    expect(screen.getByTestId("export-modal")).toHaveAttribute(
      "data-count",
      "1",
    );
  });

  it("shows an inline unlock banner inside Contributions when the donor vault is locked on this device", async () => {
    setMockResult("donor_vaults", {
      data: {
        user_id: USER_ID,
        public_key: "x".repeat(87),
        key_version: 1,
        wrapped_private_key: {},
        consent_version: "2027-01-v1",
        consented_at: "2027-01-01T00:00:00Z",
        locale: "en",
        last_backup_at: null,
        created_at: "2027-01-01T00:00:00Z",
        updated_at: "2027-01-01T00:00:00Z",
      },
      error: null,
    });

    render(
      <MemoryRouter initialEntries={["/give-dashboard"]}>
        <GiveDashboard />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(
        /Your private giving records are locked on this device/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Unlock private records" }),
    ).toHaveAttribute("href", "/give-dashboard/private-records");
  });
});
