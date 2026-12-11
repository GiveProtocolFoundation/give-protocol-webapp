import { describe, it, expect, afterEach, jest } from "@jest/globals";
import {
  getWalletBrowserLinks,
  hasInjectedWallet,
  isMobileBrowser,
} from "./mobileWallet";

describe("isMobileBrowser", () => {
  it("detects iPhone and Android user agents", () => {
    expect(
      isMobileBrowser({
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isMobileBrowser({
        userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)",
        platform: "Linux armv8l",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("detects iPadOS reporting as a Mac with touch", () => {
    expect(
      isMobileBrowser({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("returns false for desktop browsers and when navigator is missing", () => {
    expect(
      isMobileBrowser({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(isMobileBrowser(undefined)).toBe(false);
  });
});

describe("hasInjectedWallet", () => {
  const original = window.ethereum;
  afterEach(() => {
    window.ethereum = original;
  });

  it("reflects window.ethereum", () => {
    window.ethereum = undefined;
    expect(hasInjectedWallet()).toBe(false);
    window.ethereum = {
      request: jest.fn(),
    } as unknown as typeof window.ethereum;
    expect(hasInjectedWallet()).toBe(true);
  });
});

describe("getWalletBrowserLinks", () => {
  it("builds MetaMask and Coinbase Wallet links for the page", () => {
    const links = getWalletBrowserLinks(
      "https://giveprotocol.io/charity/123456789?tab=give",
    );
    expect(links).toEqual([
      {
        name: "MetaMask",
        href: "https://metamask.app.link/dapp/giveprotocol.io/charity/123456789?tab=give",
      },
      {
        name: "Coinbase Wallet",
        href: "https://go.cb-w.com/dapp?cb_url=https%3A%2F%2Fgiveprotocol.io%2Fcharity%2F123456789%3Ftab%3Dgive",
      },
    ]);
  });
});
