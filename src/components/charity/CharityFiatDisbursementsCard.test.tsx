import { describe, it, expect } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { CharityFiatDisbursementsCard } from "./CharityFiatDisbursementsCard";
import type { CharityFiatForwardingGrant } from "@/types/adminFiatForwarding";

describe("CharityFiatDisbursementsCard", () => {
  it("renders empty state when no forwarding grants exist", () => {
    render(<CharityFiatDisbursementsCard grants={[]} />);
    expect(
      screen.getByText(/Monthly Fiat Grant Disbursements/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No monthly fiat forwarding grants recorded yet/i),
    ).toBeInTheDocument();
  });

  it("renders monthly fiat forwarding grants with status and ACH/wire reference", () => {
    const grants: CharityFiatForwardingGrant[] = [
      {
        id: "grant-1",
        runId: "run-1",
        periodLabel: "2026-11",
        currency: "USD",
        clearedContributionsCents: 25000,
        feesCents: 500,
        disputeHoldsCents: 1200,
        netGrantCents: 23300,
        donationCount: 4,
        status: "sent",
        paymentMethod: "ach",
        paymentReference: "ACH-202611-0042",
        failureReason: null,
        approvedAt: "2026-12-01T10:00:00Z",
        sentAt: "2026-12-02T10:00:00Z",
        settledAt: null,
        failedAt: null,
        createdAt: "2026-12-01T09:00:00Z",
        updatedAt: "2026-12-02T10:00:00Z",
      },
    ];

    render(<CharityFiatDisbursementsCard grants={grants} />);

    expect(screen.getByText("2026-11")).toBeInTheDocument();
    expect(screen.getByText("$250.00")).toBeInTheDocument();
    expect(screen.getByText("$5.00")).toBeInTheDocument();
    expect(screen.getByText("$12.00")).toBeInTheDocument();
    expect(screen.getByText("$233.00")).toBeInTheDocument();
    expect(screen.getByText("Sent (in transit)")).toBeInTheDocument();
    expect(screen.getByText("ACH")).toBeInTheDocument();
    expect(screen.getByText("Ref: ACH-202611-0042")).toBeInTheDocument();
  });
});
