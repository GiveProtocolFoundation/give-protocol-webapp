import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PendingClaimGate from "../PendingClaimGate";
import { useAuth } from "@/contexts/AuthContext";
import {
  claimCharityProfileForUser,
  readPendingClaim,
} from "@/services/charityProfileService";

const mockUseAuth = jest.mocked(useAuth);
const mockClaim = jest.mocked(claimCharityProfileForUser);
const mockReadPendingClaim = jest.mocked(readPendingClaim);
const mockRefreshSession = jest.fn(() => Promise.resolve());

const claim = {
  ein: "123456789",
  signerName: "Jane Doe",
  signerEmail: "jane@example.com",
  secondContactName: "John Smith",
  secondContactEmail: "john@example.com",
};

/** Renders the gate around a stand-in portal. */
const renderGate = () =>
  render(
    <PendingClaimGate>
      <div>Portal</div>
    </PendingClaimGate>,
  );

describe("PendingClaimGate", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const userMetadata = { pending_claim: claim };
    mockUseAuth.mockReturnValue({
      user: { id: "user-1", user_metadata: userMetadata },
      refreshSession: mockRefreshSession,
    } as unknown as ReturnType<typeof useAuth>);
    mockReadPendingClaim.mockReturnValue(claim);
    mockClaim.mockResolvedValue({ profile: null, error: null });
  });

  it("opens the portal without claiming when no claim is saved", () => {
    mockReadPendingClaim.mockReturnValue(null);
    renderGate();
    expect(screen.getByText("Portal")).toBeInTheDocument();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it("submits the saved claim once, then opens the portal", async () => {
    renderGate();
    expect(screen.getByText("Submitting your claim...")).toBeInTheDocument();
    expect(screen.queryByText("Portal")).not.toBeInTheDocument();
    expect(await screen.findByText("Portal")).toBeInTheDocument();
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(mockClaim).toHaveBeenCalledWith(claim);
    expect(mockRefreshSession).toHaveBeenCalledTimes(1);
  });

  it("shows why a claim failed above the portal and lets them retry", async () => {
    mockClaim.mockResolvedValueOnce({ profile: null, error: "Already taken" });
    renderGate();
    expect(
      await screen.findByText("Your claim was not submitted: Already taken"),
    ).toBeInTheDocument();
    expect(screen.getByText("Portal")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    expect(await screen.findByText("Portal")).toBeInTheDocument();
    expect(mockClaim).toHaveBeenCalledTimes(2);
  });
});
