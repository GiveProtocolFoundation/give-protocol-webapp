import { describe, it, expect } from "@jest/globals";
import { getAppBaseUrl, getOAuthRedirectUrl } from "./appUrl";

describe("getAppBaseUrl", () => {
  it("uses the configured base URL, without a trailing slash", () => {
    expect(getAppBaseUrl("https://app.example.org/")).toBe(
      "https://app.example.org",
    );
  });

  it("falls back to the current origin when VITE_APP_BASE_URL is unset", () => {
    expect(getAppBaseUrl()).toBe(window.location.origin);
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

describe("getAppBaseUrl inside the app shell", () => {
  const shellWindow = {
    location: { origin: "https://localhost" },
  } as Pick<Window, "location">;

  it("uses VITE_APP_BASE_URL when it is set", () => {
    expect(getAppBaseUrl("https://giveprotocol.io/", shellWindow, true)).toBe(
      "https://giveprotocol.io",
    );
  });

  it("never returns the https://localhost shell origin", () => {
    expect(getAppBaseUrl("", shellWindow, true)).toBe(
      "https://giveprotocol.io",
    );
  });

  it("keeps the current origin on the website", () => {
    expect(getAppBaseUrl("", shellWindow, false)).toBe("https://localhost");
  });
});

describe("getOAuthRedirectUrl", () => {
  it("returns to the app's own scheme inside the app shell", () => {
    expect(getOAuthRedirectUrl("/login", true)).toBe(
      "giveprotocol://auth/callback",
    );
  });

  it("keeps the website path on the website", () => {
    expect(getOAuthRedirectUrl("/login", false)).toBe(
      `${window.location.origin}/login`,
    );
  });
});
