import { jest } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { RequestCharityWidget } from "./RequestCharityWidget";

jest.mock("@/services/charityDataService", () => ({
  submitCharityRequest: jest.fn().mockResolvedValue(true),
  hasUserRequestedCharity: jest.fn().mockResolvedValue(false),
}));

describe("RequestCharityWidget", () => {
  it("says the charity has not joined and offers to invite it", () => {
    render(<RequestCharityWidget ein="991230003" charityName="Green Earth" />);

    expect(
      screen.getByText(
        "This organization has not joined Give Protocol. You can ask us to invite it to join and confirm its details.",
      ),
    ).toBeInTheDocument();
  });

  it("no longer renders the contradictory 'until the charity is verified' copy (GIV-986)", () => {
    render(<RequestCharityWidget ein="991230003" charityName="Green Earth" />);

    expect(
      screen.queryByText(/until the charity is verified/i),
    ).not.toBeInTheDocument();
  });

  it("renders the request button", () => {
    render(<RequestCharityWidget ein="991230003" charityName="Green Earth" />);

    expect(
      screen.getByRole("button", { name: /ask this charity to join/i }),
    ).toBeInTheDocument();
  });
});
