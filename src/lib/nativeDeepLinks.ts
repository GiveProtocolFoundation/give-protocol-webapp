/**
 * Links that open the Android app (App Links on https://giveprotocol.io and the
 * giveprotocol:// scheme), turned into in-app navigation. The existing pages
 * (AuthCallback, ResetPassword) handle the URL exactly as on the website.
 */

import { getNativeScheme, NATIVE_APP_SITE_URL } from "@/lib/platform";

/** Auth paths the App Link brings into the app (see AndroidManifest.xml). */
export const APP_LINK_AUTH_PATHS: readonly string[] = [
  "/auth/callback",
  "/auth/confirm",
  "/auth/reset-password",
];

/** Path the wallet returns to after the donor approves (metadata.redirect). */
export const WALLET_RETURN_PATH = "/wc";

/** What to do with a link that opened the app. */
export type DeepLinkAction =
  | { kind: "navigate"; to: string }
  | { kind: "reload"; to: string }
  | { kind: "ignore" };

/** Path, query and fragment of a link. */
interface LinkParts {
  path: string;
  search: string;
  hash: string;
}

/**
 * Split an incoming link into path, query and fragment, accepting only the
 * public site and the app's own scheme.
 * @param url - URL the app was opened with
 * @param scheme - The app's custom scheme
 * @param siteUrl - The public site URL
 * @returns The parts, or null for any other link
 */
function parseLink(
  url: string,
  scheme: string,
  siteUrl: string,
): LinkParts | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol === `${scheme}:`) {
    // giveprotocol://auth/callback?x parses as host "auth", path "/callback".
    const path = `/${parsed.host}${parsed.pathname}`.replace(/\/+$/, "");
    return { path: path || "/", search: parsed.search, hash: parsed.hash };
  }
  if (parsed.origin === new URL(siteUrl).origin) {
    const path = parsed.pathname.replace(/\/+$/, "");
    return { path: path || "/", search: parsed.search, hash: parsed.hash };
  }
  return null;
}

/**
 * Whether supabase-js must read this link on page start: a PKCE `code` or an
 * implicit-flow token in the fragment. supabase-js only checks the URL when it
 * starts (detectSessionInUrl), so these links reload the bundled page instead
 * of a router navigation. `token_hash` links are handled by AuthCallback itself.
 * @param parts - Link parts
 * @returns True when the page must start on this URL
 */
function needsSessionDetection(parts: LinkParts): boolean {
  const query = new URLSearchParams(parts.search);
  if (query.has("code")) return true;
  const fragment = new URLSearchParams(parts.hash.replace(/^#/, ""));
  return fragment.has("access_token") || fragment.has("error");
}

/**
 * Decide what a link that opened the app should do.
 * @param url - URL from the appUrlOpen event
 * @param scheme - The app's custom scheme (defaults to VITE_NATIVE_SCHEME)
 * @param siteUrl - The public site URL
 * @returns Navigate within the app, reload the page on that path, or ignore
 */
export function resolveDeepLink(
  url: string,
  scheme: string = getNativeScheme(),
  siteUrl: string = NATIVE_APP_SITE_URL,
): DeepLinkAction {
  const parts = parseLink(url, scheme, siteUrl);
  if (!parts) return { kind: "ignore" };
  // The wallet return only brings the app to the front; the WalletConnect
  // relay delivers the approval to the page that is already open.
  if (parts.path === WALLET_RETURN_PATH) return { kind: "ignore" };
  if (!APP_LINK_AUTH_PATHS.includes(parts.path)) return { kind: "ignore" };
  const to = `${parts.path}${parts.search}${parts.hash}`;
  return needsSessionDetection(parts)
    ? { kind: "reload", to }
    : { kind: "navigate", to };
}

/** Receivers for the two kinds of hand-off. */
export interface DeepLinkTargets {
  navigate: (_to: string) => void;
  reload: (_to: string) => void;
}

/**
 * Build the appUrlOpen listener that hands links to React Router.
 * @param targets - Router navigation and full-page reload
 * @returns Listener for App.addListener("appUrlOpen", ...)
 */
export function createAppUrlOpenHandler(
  targets: DeepLinkTargets,
): (_event: { url: string }) => void {
  return function handleAppUrlOpen(event: { url: string }): void {
    const action = resolveDeepLink(event.url);
    if (action.kind === "navigate") targets.navigate(action.to);
    if (action.kind === "reload") targets.reload(action.to);
  };
}
