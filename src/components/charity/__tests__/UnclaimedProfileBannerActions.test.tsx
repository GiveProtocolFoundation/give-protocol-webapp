import { describe, it, expect } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { UnclaimedProfileBanner } from "../UnclaimedProfileBanner";

/** Renders the banner with a stand-in claim page. */
function renderBanner() {
  render(
    <MemoryRouter initialEntries={["/charity/123456789"]}>
      <Routes>
        <Route
          path="/charity/:ein"
          element={<UnclaimedProfileBanner ein="123456789" />}
        />
        <Route path="/claim/:ein" element={<p>Claim page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("UnclaimedProfileBanner", () => {
  it("lets a charity ask for removal without an account", () => {
    renderBanner();
    expect(
      screen.getByRole("link", { name: "Request removal" }),
    ).toHaveAttribute(
      "href",
      "mailto:support@giveprotocol.io?subject=Remove%20profile%20123456789",
    );
  });

  it("opens the claim page", () => {
    renderBanner();
    fireEvent.click(screen.getByRole("button", { name: "Claim this profile" }));
    expect(screen.getByText("Claim page")).toBeTruthy();
  });

  it("can be dismissed", () => {
    renderBanner();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Request removal")).toBeNull();
  });
});
