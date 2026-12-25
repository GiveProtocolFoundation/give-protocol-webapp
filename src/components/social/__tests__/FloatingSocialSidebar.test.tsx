import { describe, it, expect } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { FloatingSocialSidebar } from "../FloatingSocialSidebar";

describe("FloatingSocialSidebar mobile layout", () => {
  it("renders mobile share bar in-flow (not fixed bottom-0) with 44x44px touch targets", () => {
    render(<FloatingSocialSidebar title="Clean Water Initiative" />);

    const shareBars = screen.getAllByLabelText("Share this page");
    const mobileBar = shareBars.find((el) =>
      el.className.includes("md:hidden"),
    );

    expect(mobileBar).toBeDefined();
    expect(mobileBar?.className).not.toContain("fixed");
    expect(mobileBar?.className).not.toContain("bottom-0");
    expect(mobileBar?.className).toContain("gap-2");

    const buttons = mobileBar?.querySelectorAll("button") ?? [];
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((btn) => {
      expect(btn.className).toContain("h-11");
      expect(btn.className).toContain("w-11");
    });
  });
});
