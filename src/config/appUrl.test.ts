import { describe, it, expect } from "@jest/globals";
import { getAppBaseUrl } from "./appUrl";

describe("getAppBaseUrl", () => {
  it("uses the configured base URL, without a trailing slash", () => {
    expect(getAppBaseUrl("https://app.example.org/")).toBe(
      "https://app.example.org",
    );
  });

  it("falls back to the current origin when VITE_APP_BASE_URL is unset", () => {
    expect(getAppBaseUrl()).toBe(window.location.origin);
    expect(getAppBaseUrl(undefined)).toBe(window.location.origin);
  });

  it("ignores a blank value", () => {
    expect(getAppBaseUrl("   ")).toBe(window.location.origin);
  });
});

describe("getAppBaseUrl under SSR", () => {
  it("returns the production URL when there is no window", () => {
    expect(getAppBaseUrl(undefined, null)).toBe("https://giveprotocol.io");
  });

  it("still prefers a configured base URL", () => {
    expect(getAppBaseUrl("https://app.example.org", null)).toBe(
      "https://app.example.org",
    );
  });
});
