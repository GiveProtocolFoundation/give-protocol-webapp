import { jest } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { ApplicationsTab } from "./ApplicationsTab";

describe("ApplicationsTab", () => {
  const sampleApps = [
    {
      id: "app-1",
      full_name: "Alice Volunteer",
      created_at: "2026-12-01T12:00:00Z",
      skills: ["React", "Design"],
      experience: "5 years mentoring",
      opportunity: { id: "opp-1", title: "Frontend Mentor" },
    },
  ];

  it("renders empty state when there are no pending applications", () => {
    render(
      <ApplicationsTab
        pendingApplications={[]}
        onAccept={jest.fn()}
        onReject={jest.fn()}
      />,
    );
    expect(screen.getByText("No pending applications")).toBeInTheDocument();
  });

  it("wires Accept and Reject callbacks with the application id", () => {
    const onAccept = jest.fn();
    const onReject = jest.fn();

    render(
      <ApplicationsTab
        pendingApplications={sampleApps}
        onAccept={onAccept}
        onReject={onReject}
      />,
    );

    expect(screen.getByText("Alice Volunteer")).toBeInTheDocument();
    expect(screen.getByText("Frontend Mentor")).toBeInTheDocument();
    expect(screen.getByText("5 years mentoring")).toBeInTheDocument();
    expect(screen.getByText("React")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /accept/i }));
    expect(onAccept).toHaveBeenCalledWith("app-1");

    fireEvent.click(screen.getByRole("button", { name: /reject/i }));
    expect(onReject).toHaveBeenCalledWith("app-1");
  });

  it("disables action buttons while processing the application", () => {
    render(
      <ApplicationsTab
        pendingApplications={sampleApps}
        onAccept={jest.fn()}
        onReject={jest.fn()}
        processingId="app-1"
      />,
    );

    expect(screen.getByRole("button", { name: /accept/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /reject/i })).toBeDisabled();
  });
});
