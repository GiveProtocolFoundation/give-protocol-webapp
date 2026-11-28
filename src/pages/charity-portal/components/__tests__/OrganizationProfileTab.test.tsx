import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { setMockResult, resetMockState } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import {
  fetchCharityProfileAssets,
  fetchCharityProfileAssetsByEin,
  claimCharityProfileBySignerEmail,
  fetchCharityProfileByName,
  repairClaimedBy,
} from "@/services/charityProfileService";
import { hasPendingCharityClaim } from "@/services/charityDataService";
import { OrganizationProfileTab } from "../OrganizationProfileTab";

const mockUseAuth = jest.mocked(useAuth);
const mockFetchCharityProfileAssets = jest.mocked(fetchCharityProfileAssets);
const mockFetchByEin = jest.mocked(fetchCharityProfileAssetsByEin);
const mockClaimByEmail = jest.mocked(claimCharityProfileBySignerEmail);
const mockFetchByName = jest.mocked(fetchCharityProfileByName);
const mockHasPendingClaim = jest.mocked(hasPendingCharityClaim);
const _mockRepair = jest.mocked(repairClaimedBy);

const USER_ID = "user-abc";

const ownerAuthState = {
  user: { id: USER_ID } as ReturnType<typeof useAuth>["user"],
  loading: false,
  error: null,
  userType: null,
  login: jest.fn(),
  loginWithGoogle: jest.fn(),
  loginWithApple: jest.fn(),
  logout: jest.fn(),
  resetPassword: jest.fn(),
  refreshSession: jest.fn(),
  register: jest.fn(),
  sendUsernameReminder: jest.fn(),
} as const;

describe("OrganizationProfileTab", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetMockState();
    mockUseAuth.mockReturnValue(ownerAuthState);
    setMockResult("profiles", { data: { meta: null }, error: null });
    mockFetchCharityProfileAssets.mockResolvedValue({
      ein: "12-3456789",
      logoUrl: null,
      bannerImageUrl: null,
      claimedByUserId: USER_ID,
    });
    mockFetchByEin.mockResolvedValue(null);
    mockClaimByEmail.mockResolvedValue(null);
    mockFetchByName.mockResolvedValue(null);
    mockHasPendingClaim.mockResolvedValue(false);
  });

  it("renders OrganizationProfileForm after loading", async () => {
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    const saveBtn = await screen.findByRole("button", {
      name: /save changes/i,
    });
    expect(saveBtn).toBeInTheDocument();
  });

  it("renders LogoBannerUploadCard when charity_profiles row exists for the user", async () => {
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/logo & banner/i)).toBeInTheDocument();
    });
  });

  it("shows warning when no charity_profiles row found", async () => {
    mockFetchCharityProfileAssets.mockResolvedValue(null);
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: /save changes/i });
    expect(
      screen.getByText(/logo & banner upload is not available yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/find and claim your organization/i),
    ).toBeInTheDocument();
  });

  it("shows under-review state when the user has a pending claim request", async () => {
    mockFetchCharityProfileAssets.mockResolvedValue(null);
    mockHasPendingClaim.mockResolvedValue(true);
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await screen.findByText(/your claim is under review/i);
    expect(
      screen.queryByText(/logo & banner upload is not available yet/i),
    ).not.toBeInTheDocument();
  });

  it("falls back to EIN lookup when claimed_by returns nothing", async () => {
    mockFetchCharityProfileAssets.mockResolvedValue(null);
    mockFetchByEin.mockResolvedValue({
      ein: "98-7654321",
      logoUrl: null,
      bannerImageUrl: null,
      claimedByUserId: null,
    });
    mockUseAuth.mockReturnValue({
      ...ownerAuthState,
      user: {
        id: USER_ID,
        user_metadata: { ein: "98-7654321" },
      } as ReturnType<typeof useAuth>["user"],
    });
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/logo & banner/i)).toBeInTheDocument();
    });
    expect(mockFetchByEin).toHaveBeenCalledWith("98-7654321");
  });

  it("falls back to signer email RPC when both claimed_by and EIN fail", async () => {
    mockFetchCharityProfileAssets.mockResolvedValue(null);
    mockFetchByEin.mockResolvedValue(null);
    mockClaimByEmail.mockResolvedValue({
      id: "cp-55",
      ein: "55-1234567",
      name: "Signer Charity",
      logoUrl: null,
      bannerImageUrl: null,
      claimedByUserId: USER_ID,
    });
    mockUseAuth.mockReturnValue({
      ...ownerAuthState,
      user: {
        id: USER_ID,
        email: "signer@example.com",
        user_metadata: {},
      } as ReturnType<typeof useAuth>["user"],
    });
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/logo & banner/i)).toBeInTheDocument();
    });
    // New RPC takes no params (uses auth.email() server-side)
    expect(mockClaimByEmail).toHaveBeenCalledWith();
  });

  it("falls back to org name when all other lookups fail", async () => {
    mockFetchCharityProfileAssets.mockResolvedValue(null);
    mockFetchByEin.mockResolvedValue(null);
    mockClaimByEmail.mockResolvedValue(null);
    mockFetchByName.mockResolvedValue({
      ein: "77-9999999",
      logoUrl: null,
      bannerImageUrl: null,
      claimedByUserId: null,
    });
    mockUseAuth.mockReturnValue({
      ...ownerAuthState,
      user: {
        id: USER_ID,
        email: "test@example.com",
        user_metadata: { organizationName: "Test Charity" },
      } as ReturnType<typeof useAuth>["user"],
    });
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByText(/logo & banner/i)).toBeInTheDocument();
    });
    expect(mockFetchByName).toHaveBeenCalledWith("Test Charity");
  });

  it("shows warning instead of upload card when no user is logged in", async () => {
    mockUseAuth.mockReturnValue({
      ...ownerAuthState,
      user: null,
    });
    render(
      <MemoryRouter>
        <OrganizationProfileTab profileId="profile-123" />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: /save changes/i });
    expect(
      screen.getByText(/logo & banner upload is not available yet/i),
    ).toBeInTheDocument();
    expect(mockFetchCharityProfileAssets).not.toHaveBeenCalled();
  });
});
