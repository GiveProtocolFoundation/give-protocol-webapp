import { jest } from "@jest/globals";
import { render, screen, waitFor } from "@testing-library/react";
import { supabase } from "@/lib/supabase";
import { HeroStats, MIN_VERIFIED_ORGS_FOR_STATS } from "./HeroStats";

const mockRpc = supabase.rpc as unknown as jest.Mock<
  (...args: unknown[]) => Promise<unknown>
>;

describe("HeroStats", () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it("shows real counts once verified organizations meet the threshold", async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          verified_organizations: 1234,
          charitable_sectors: 5,
          verified_volunteer_hours: "98.6",
        },
      ],
      error: null,
    });
    render(<HeroStats />);

    expect(await screen.findByText("1,234")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    // Hours are rounded for display.
    expect(screen.getByText("99")).toBeInTheDocument();
    // Networks come from configuration.
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("Networks supported")).toBeInTheDocument();
    expect(screen.getByText("Charitable sectors")).toBeInTheDocument();
    expect(screen.getByText("Verified organizations")).toBeInTheDocument();
    expect(screen.getByText("Volunteer hours")).toBeInTheDocument();
  });

  it("shows the Available today panel when verified organizations are below threshold", async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          verified_organizations: MIN_VERIFIED_ORGS_FOR_STATS - 1,
          charitable_sectors: 1,
          verified_volunteer_hours: "0",
        },
      ],
      error: null,
    });
    render(<HeroStats />);

    await waitFor(() =>
      expect(screen.getByText("Available today")).toBeInTheDocument(),
    );
    expect(screen.getByText("Private giving records")).toBeInTheDocument();
    expect(screen.getByText("Public registry lookup")).toBeInTheDocument();
    expect(screen.getByText("Consent-first verification")).toBeInTheDocument();
    expect(screen.queryByText("Volunteer hours")).not.toBeInTheDocument();
  });

  it("falls back to the Available today panel without invented numbers when the fetch fails", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    render(<HeroStats />);

    await waitFor(() =>
      expect(screen.getByText("Available today")).toBeInTheDocument(),
    );
    expect(screen.queryByText("3+")).not.toBeInTheDocument();
    expect(screen.queryByText("Verified organizations")).not.toBeInTheDocument();
  });
});
