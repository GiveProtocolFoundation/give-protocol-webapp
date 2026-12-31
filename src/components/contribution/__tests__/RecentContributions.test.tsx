import React from "react";
import { jest } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { useUnifiedContributions } from "@/hooks/useContributionStats";
import { RecentContributions } from "../RecentContributions";

const mockUseContributions = jest.mocked(useUnifiedContributions);

/**
 * Show one gift
 * @param amounts - Its amounts
 */
function showGift(amounts: { amount: number; amountUsd?: number }): void {
  mockUseContributions.mockReturnValue({
    data: [
      {
        id: "d1",
        type: "donation",
        userId: "u1",
        date: "2026-12-30",
        createdAt: "2026-12-30",
        organizationName: "Test Charity",
        status: "completed",
        ...amounts,
      },
    ],
    isLoading: false,
  } as unknown as ReturnType<typeof useUnifiedContributions>);
  render(<RecentContributions />);
}

describe("RecentContributions", () => {
  it("shows a crypto gift's dollar value, not its number of tokens", () => {
    showGift({ amount: 2, amountUsd: 3001 });
    expect(screen.getByText(/3,?001/)).toBeInTheDocument();
  });

  it("shows the amount when there is no dollar value", () => {
    showGift({ amount: 25 });
    expect(screen.getByText(/25/)).toBeInTheDocument();
  });
});
