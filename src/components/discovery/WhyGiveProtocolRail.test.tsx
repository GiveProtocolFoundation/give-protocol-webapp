import { render, screen } from "@testing-library/react";
import { WhyGiveProtocolRail } from "./WhyGiveProtocolRail";

describe("WhyGiveProtocolRail", () => {
  it("renders the heading", () => {
    render(<WhyGiveProtocolRail />);
    expect(screen.getByText("Why Give Protocol")).toBeInTheDocument();
  });

  it("renders three explainer items", () => {
    render(<WhyGiveProtocolRail />);
    expect(screen.getByText("Consent-first verification")).toBeInTheDocument();
    expect(screen.getByText("Donor-held giving records")).toBeInTheDocument();
    expect(screen.getByText("72-hour payout protection")).toBeInTheDocument();
  });

  it("renders body text for each item", () => {
    render(<WhyGiveProtocolRail />);
    expect(
      screen.getByText(/Charities prove legal identity/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Track gifts made anywhere in encrypted records/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Bank and wallet changes are held for 72 hours/),
    ).toBeInTheDocument();
  });
});
