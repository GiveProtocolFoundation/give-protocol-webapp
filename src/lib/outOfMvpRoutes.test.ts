import { describe, it, expect } from "@jest/globals";
import { hidesOutOfMvpRoutes, isOutOfMvpPath } from "./outOfMvpRoutes";

describe("isOutOfMvpPath", () => {
  it("matches the out-of-MVP routes and everything below them", () => {
    expect(isOutOfMvpPath("/portfolio/environmental")).toBe(true);
    expect(isOutOfMvpPath("/portfolio")).toBe(true);
    expect(isOutOfMvpPath("/governance")).toBe(true);
    expect(isOutOfMvpPath("/scheduled-donations")).toBe(true);
    expect(isOutOfMvpPath("/admin")).toBe(true);
    expect(isOutOfMvpPath("/admin/charities")).toBe(true);
  });

  it("leaves MVP routes alone, including look-alike prefixes", () => {
    expect(isOutOfMvpPath("/")).toBe(false);
    expect(isOutOfMvpPath("/browse")).toBe(false);
    expect(isOutOfMvpPath("/auth/callback")).toBe(false);
    expect(isOutOfMvpPath("/administration")).toBe(false);
    expect(isOutOfMvpPath("/portfolios")).toBe(false);
  });
});

describe("hidesOutOfMvpRoutes", () => {
  it("hides in the Android build or the app shell only", () => {
    expect(hidesOutOfMvpRoutes(true, false)).toBe(true);
    expect(hidesOutOfMvpRoutes(false, true)).toBe(true);
    expect(hidesOutOfMvpRoutes(false, false)).toBe(false);
  });

  it("shows everything on the website build (Jest)", () => {
    expect(hidesOutOfMvpRoutes()).toBe(false);
  });
});
