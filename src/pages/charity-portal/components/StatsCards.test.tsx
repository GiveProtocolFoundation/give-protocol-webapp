import { jest } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { StatsCards } from "./StatsCards";

jest.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

jest.mock("@/components/CurrencyDisplay", () => ({
  CurrencyDisplay: () => null,
}));

const baseProps = {
  onTransactionsClick: jest.fn(),
  onVolunteersClick: jest.fn(),
};

describe("StatsCards", () => {
  it("shows a real zero as 0", () => {
    render(
      <StatsCards
        {...baseProps}
        stats={{
          totalDonated: 0,
          volunteerHours: 0,
          skillsEndorsed: 7,
          activeVolunteers: 0,
        }}
      />,
    );
    expect(screen.getAllByText("0")).toHaveLength(2);
    expect(screen.queryByText("Couldn't load")).toBeNull();
  });

  it("says so when volunteer data could not be loaded", () => {
    render(
      <StatsCards
        {...baseProps}
        stats={{
          totalDonated: 0,
          volunteerHours: null,
          skillsEndorsed: 7,
          activeVolunteers: null,
        }}
      />,
    );
    expect(screen.getAllByText("Couldn't load")).toHaveLength(2);
    expect(screen.queryByText("0")).toBeNull();
  });
});
