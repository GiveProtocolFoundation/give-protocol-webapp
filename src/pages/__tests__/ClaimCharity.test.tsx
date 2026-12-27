import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ClaimCharity from "../ClaimCharity";

// Card, Button, LoadingSpinner, and charityProfileService are mocked via moduleNameMapper

import {
  getCharityProfileByEin,
  claimCharityProfileForUser,
} from "@/services/charityProfileService";
import { useAuth } from "@/contexts/AuthContext";

const mockGetProfile = jest.mocked(getCharityProfileByEin);
const mockClaim = jest.mocked(claimCharityProfileForUser);
const mockUseAuth = jest.mocked(useAuth);

const mockProfile = {
  id: "profile-1",
  ein: "12-3456789",
  name: "Test Charity Foundation",
  mission: "Help communities",
  description: "A test charity",
  category: "Human Services",
  city: "New York",
  state: "NY",
  website: "https://testcharity.org",
  logo_url: null,
  banner_url: null,
  is_claimed: false,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  verified: false,
  wallet_address: null,
  photos: [],
  total_revenue: 0,
  total_expenses: 0,
  net_assets: 0,
};

const renderClaimCharity = (ein = "12-3456789") =>
  render(
    <MemoryRouter initialEntries={[`/claim/${ein}`]}>
      <Routes>
        <Route path="/claim/:ein" element={<ClaimCharity />} />
        <Route
          path="/charity-portal"
          element={<div data-testid="charity-portal-page">Portal</div>}
        />
      </Routes>
    </MemoryRouter>,
  );

describe("ClaimCharity", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetProfile.mockResolvedValue(mockProfile);
    mockClaim.mockResolvedValue({ profile: mockProfile, error: null });
    mockUseAuth.mockReturnValue({
      user: {
        id: "user-123",
        email: "test@example.com",
        user_metadata: {},
        app_metadata: {},
        aud: "authenticated",
        created_at: "2024-01-01T00:00:00Z",
      },
      loading: false,
      error: null,
      userType: "charity",
      login: jest.fn(),
      loginWithGoogle: jest.fn(),
      logout: jest.fn(),
      resetPassword: jest.fn(),
      refreshSession: jest.fn(),
      register: jest.fn(),
      sendUsernameReminder: jest.fn(),
    } as ReturnType<typeof useAuth>);
  });

  describe("Loading state", () => {
    it("shows loading spinner before data loads", () => {
      mockGetProfile.mockImplementation(
        () =>
          new Promise(() => {
            // Never resolves to keep loading state
          }),
      );
      renderClaimCharity();
      expect(screen.getByTestId("loading-spinner")).toBeInTheDocument();
    });
  });

  describe("Page header", () => {
    it("renders the Claim Organization heading", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Claim Organization")).toBeInTheDocument();
      });
    });

    it("renders the charity name when profile loads", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText(/Test Charity Foundation/)).toBeInTheDocument();
      });
    });

    it("renders the Tax ID when profile loads", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText(/Tax ID 12-3456789/)).toBeInTheDocument();
      });
    });
  });

  describe("Step indicator", () => {
    it("renders the Verify Identity step label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Verify Identity")).toBeInTheDocument();
      });
    });

    it("renders the Confirm Organization step label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Confirm Organization")).toBeInTheDocument();
      });
    });

    it("renders the Wallet Setup step label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Wallet Setup")).toBeInTheDocument();
      });
    });

    it("renders the Complete step label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Complete")).toBeInTheDocument();
      });
    });
  });

  describe("Verify Identity form", () => {
    it("renders the Step 1 heading", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByText("Step 1: Verify Your Identity"),
        ).toBeInTheDocument();
      });
    });

    it("renders the role selection label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByText("Your role at this organization"),
        ).toBeInTheDocument();
      });
    });

    it("renders the role select dropdown", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
    });

    it("renders role options in the dropdown", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Select a role...")).toBeInTheDocument();
      });
      expect(screen.getByText("Executive Director")).toBeInTheDocument();
      expect(screen.getByText("Staff")).toBeInTheDocument();
      expect(screen.getByText("Board Member")).toBeInTheDocument();
      expect(screen.getByText("Volunteer")).toBeInTheDocument();
      expect(screen.getByText("Other")).toBeInTheDocument();
    });

    it("renders the email input label", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Work email address")).toBeInTheDocument();
      });
    });

    it("renders the email input with placeholder", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByPlaceholderText("you@organization.org"),
        ).toBeInTheDocument();
      });
    });

    it("renders the email domain note", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByText(/Your email domain will be cross-referenced/),
        ).toBeInTheDocument();
      });
    });

    it("renders the Continue button", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Continue")).toBeInTheDocument();
      });
    });

    it("renders the Continue button as disabled when fields are empty", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Continue")).toBeDisabled();
      });
    });

    it("enables the Continue button when all required fields are filled", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
      fireEvent.change(
        screen.getByLabelText("Your role at this organization"),
        {
          target: { value: "Staff" },
        },
      );
      fireEvent.change(screen.getByLabelText("Your full name"), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText("Work email address"), {
        target: { value: "user@charity.org" },
      });
      fireEvent.change(screen.getByLabelText("Second contact name"), {
        target: { value: "John Smith" },
      });
      fireEvent.change(screen.getByLabelText("Second contact email"), {
        target: { value: "john@charity.org" },
      });
      expect(screen.getByText("Continue")).not.toBeDisabled();
    });

    it("calls claimCharityProfileForUser when Continue is clicked with valid inputs", async () => {
      renderClaimCharity("12-3456789");
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
      fireEvent.change(
        screen.getByLabelText("Your role at this organization"),
        {
          target: { value: "Staff" },
        },
      );
      fireEvent.change(screen.getByLabelText("Your full name"), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText("Work email address"), {
        target: { value: "user@charity.org" },
      });
      fireEvent.change(screen.getByLabelText("Second contact name"), {
        target: { value: "John Smith" },
      });
      fireEvent.change(screen.getByLabelText("Second contact email"), {
        target: { value: "john@charity.org" },
      });
      fireEvent.click(screen.getByText("Continue"));
      await waitFor(() => {
        expect(mockClaim).toHaveBeenCalledWith({
          ein: "12-3456789",
          signerName: "Jane Doe",
          signerEmail: "user@charity.org",
          secondContactName: "John Smith",
          secondContactEmail: "john@charity.org",
        });
      });
    });

    it("navigates to charity-portal after a successful claim", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
      fireEvent.change(
        screen.getByLabelText("Your role at this organization"),
        {
          target: { value: "Executive Director" },
        },
      );
      fireEvent.change(screen.getByLabelText("Your full name"), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText("Work email address"), {
        target: { value: "director@charity.org" },
      });
      fireEvent.change(screen.getByLabelText("Second contact name"), {
        target: { value: "John Smith" },
      });
      fireEvent.change(screen.getByLabelText("Second contact email"), {
        target: { value: "john@charity.org" },
      });
      fireEvent.click(screen.getByText("Continue"));
      await waitFor(() => {
        expect(screen.getByTestId("charity-portal-page")).toBeInTheDocument();
      });
    });

    it("shows error message when the claim fails", async () => {
      mockClaim.mockResolvedValue({
        profile: null,
        error: "Charity profile is already claimed (status: verified)",
      });
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
      fireEvent.change(
        screen.getByLabelText("Your role at this organization"),
        {
          target: { value: "Staff" },
        },
      );
      fireEvent.change(screen.getByLabelText("Your full name"), {
        target: { value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText("Work email address"), {
        target: { value: "user@charity.org" },
      });
      fireEvent.change(screen.getByLabelText("Second contact name"), {
        target: { value: "John Smith" },
      });
      fireEvent.change(screen.getByLabelText("Second contact email"), {
        target: { value: "john@charity.org" },
      });
      fireEvent.click(screen.getByText("Continue"));
      await waitFor(() => {
        expect(
          screen.getByText(/Charity profile is already claimed/),
        ).toBeInTheDocument();
      });
    });

    it("allows selecting a role", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(
          screen.getByLabelText("Your role at this organization"),
        ).toBeInTheDocument();
      });
      const select = screen.getByLabelText("Your role at this organization");
      fireEvent.change(select, { target: { value: "Staff" } });
      expect(select).toHaveValue("Staff");
    });

    it("allows entering an email", async () => {
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByLabelText("Work email address")).toBeInTheDocument();
      });
      const input = screen.getByLabelText("Work email address");
      fireEvent.change(input, { target: { value: "user@charity.org" } });
      expect(input).toHaveValue("user@charity.org");
    });
  });

  describe("Visitors who can't claim with this account", () => {
    /** Signs in as the given account, or signs out when it is null. */
    const signInAs = (userType: "donor" | "charity" | null) => {
      mockUseAuth.mockReturnValue({
        user: userType === null ? null : { id: "user-123", user_metadata: {} },
        loading: false,
        userType,
      } as unknown as ReturnType<typeof useAuth>);
    };

    it("offers the sign-up claim form and a sign-in link when signed out", async () => {
      signInAs(null);
      renderClaimCharity();
      expect(
        await screen.findByText("Claim Form for Test Charity Foundation"),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
        "href",
        "/auth",
      );
      expect(
        screen.queryByText("Step 1: Verify Your Identity"),
      ).not.toBeInTheDocument();
    });

    it("tells a donor account that it can't claim", async () => {
      signInAs("donor");
      renderClaimCharity();
      expect(
        await screen.findByText(/Only a charity account can claim/),
      ).toBeInTheDocument();
      expect(screen.queryByText("Continue")).not.toBeInTheDocument();
    });

    it("says so when someone else has claimed the organization", async () => {
      signInAs(null);
      mockGetProfile.mockResolvedValue({
        ...mockProfile,
        status: "claimed-pending",
        claimed_by: "someone-else",
      } as unknown as Awaited<ReturnType<typeof getCharityProfileByEin>>);
      renderClaimCharity();
      expect(
        await screen.findByText(/has already been claimed/),
      ).toBeInTheDocument();
    });
  });

  describe("Profile not found", () => {
    it("says the organization was not found when profile is null", async () => {
      mockGetProfile.mockResolvedValue(null);
      renderClaimCharity();
      await waitFor(() => {
        expect(screen.getByText("Claim Organization")).toBeInTheDocument();
      });
      expect(
        screen.getByText(/couldn't load an organization/),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/Test Charity Foundation/),
      ).not.toBeInTheDocument();
    });
  });

  describe("Service call", () => {
    it("calls getCharityProfileByEin with the EIN from the URL", async () => {
      renderClaimCharity("98-7654321");
      await waitFor(() => {
        expect(mockGetProfile).toHaveBeenCalledWith("98-7654321");
      });
    });
  });
});
