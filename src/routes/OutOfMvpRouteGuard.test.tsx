import { describe, it, expect } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { OutOfMvpRouteGuard } from "./OutOfMvpRouteGuard";

/**
 * Render the guard around a small route table.
 * @param path - Starting path
 * @param hide - Whether out-of-MVP routes are hidden
 * @returns Render result
 */
function renderAt(path: string, hide?: boolean) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <OutOfMvpRouteGuard hide={hide}>
        <Routes>
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/governance" element={<p>Governance page</p>} />
          <Route path="/admin/*" element={<p>Admin page</p>} />
          <Route path="/portfolio/:id" element={<p>Portfolio page</p>} />
          <Route
            path="/scheduled-donations"
            element={<p>Scheduled page</p>}
          />
          <Route path="/browse" element={<p>Browse page</p>} />
        </Routes>
      </OutOfMvpRouteGuard>
    </MemoryRouter>,
  );
}

describe("OutOfMvpRouteGuard in the Android build", () => {
  it.each([
    "/governance",
    "/admin/charities",
    "/portfolio/education",
    "/scheduled-donations",
  ])("sends %s to the home page", (path) => {
    renderAt(path, true);
    expect(screen.getByText("Home page")).toBeInTheDocument();
  });

  it("keeps MVP routes", () => {
    renderAt("/browse", true);
    expect(screen.getByText("Browse page")).toBeInTheDocument();
  });
});

describe("OutOfMvpRouteGuard on the website", () => {
  it("keeps every route when not hiding", () => {
    renderAt("/governance", false);
    expect(screen.getByText("Governance page")).toBeInTheDocument();
  });

  it("defaults to the website behaviour under Jest", () => {
    renderAt("/admin/charities");
    expect(screen.getByText("Admin page")).toBeInTheDocument();
  });
});
