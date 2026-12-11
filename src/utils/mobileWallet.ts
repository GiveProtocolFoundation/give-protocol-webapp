/**
 * Helpers for reaching wallets from a phone browser.
 */

/** A link that opens the current page inside a wallet app's own browser. */
export interface WalletBrowserLink {
  name: string;
  href: string;
}

/**
 * Whether the page runs in a phone or tablet browser.
 * @param nav - Navigator to inspect (defaults to the global navigator)
 * @returns True on iOS, iPadOS and Android
 */
export function isMobileBrowser(
  nav:
    | Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">
    | undefined = typeof navigator === "undefined" ? undefined : navigator,
): boolean {
  if (nav === undefined) return false;
  if (/Android|iPhone|iPad|iPod/i.test(nav.userAgent)) return true;
  // iPadOS reports itself as a Mac; touch support gives it away.
  return nav.platform === "MacIntel" && nav.maxTouchPoints > 1;
}

/**
 * Whether a browser-injected wallet (window.ethereum) is present.
 * @returns True when an injected EIP-1193 provider exists
 */
export function hasInjectedWallet(): boolean {
  return (
    typeof window !== "undefined" && typeof window.ethereum !== "undefined"
  );
}

/**
 * Links that reopen a page inside MetaMask's or Coinbase Wallet's in-app browser.
 * A fallback for phones where the WalletConnect return trip is unreliable.
 * @param pageUrl - Absolute https URL of the page to open
 * @returns Wallet browser links
 */
export function getWalletBrowserLinks(pageUrl: string): WalletBrowserLink[] {
  const url = new URL(pageUrl);
  const withoutScheme = `${url.host}${url.pathname}${url.search}${url.hash}`;
  return [
    {
      name: "MetaMask",
      href: `https://metamask.app.link/dapp/${withoutScheme}`,
    },
    {
      name: "Coinbase Wallet",
      href: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url.toString())}`,
    },
  ];
}
