import { describe, it, expect } from "@jest/globals";
import { renderHook } from "@testing-library/react";
import { useNoIndex } from "./useNoIndex";

/** The robots tag now on the page, if any. */
const robots = () => document.head.querySelector('meta[name="robots"]');

describe("useNoIndex", () => {
  it("adds the tag while active and removes it afterwards", () => {
    const { rerender, unmount } = renderHook(
      ({ isActive }) => useNoIndex(isActive),
      { initialProps: { isActive: true } },
    );
    expect(robots()?.getAttribute("content")).toBe("noindex");
    rerender({ isActive: false });
    expect(robots()).toBeNull();
    rerender({ isActive: true });
    unmount();
    expect(robots()).toBeNull();
  });
});
