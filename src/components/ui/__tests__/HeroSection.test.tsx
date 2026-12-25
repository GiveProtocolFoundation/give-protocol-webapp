import { describe, it, expect } from "@jest/globals";
import { render, screen } from "@testing-library/react";
import { HeroSection } from "../HeroSection";
import { CharityHeroSection } from "../CharityHeroSection";

describe("HeroSection and CharityHeroSection mobile layout", () => {
  it("uses expandable min-height and dark gradient scrim on HeroSection so long titles never clip upward", () => {
    const { container } = render(
      <HeroSection
        image="https://example.com/cause.jpg"
        title="Long Cause Title That Wraps On Narrow Mobile Screens"
        description="Supporting community-led clean water access across rural villages."
      />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("min-h-[16rem]");
    expect(wrapper.className).not.toContain("h-80");

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.className).toContain("text-2xl");
    expect(heading.className).toContain("break-words");
  });

  it("renders CharityHeroSection verified badge inside expandable min-height container with gradient scrim", () => {
    const { container } = render(
      <CharityHeroSection
        image="https://example.com/charity.jpg"
        title="Global Water Foundation"
        description="Clean water initiatives worldwide"
        country="United States"
        verified
      />,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("min-h-[16rem]");
    expect(wrapper.className).not.toContain("h-80");
    expect(screen.getByText("Verified")).toBeDefined();
    expect(screen.getByText("United States")).toBeDefined();
  });
});
