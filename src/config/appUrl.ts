import { getEnv } from "@/config/env";
import { getNativeScheme, isNativeApp } from "@/lib/platform";

const FALLBACK_BASE_URL = "https://giveprotocol.io";

/**
 * Base URL used to build auth redirect links (email confirmation, magic link,
 * password reset, OAuth). An app shell sets VITE_APP_BASE_URL so links return to
 * the app; on the website it stays the current origin.
 * Inside the app shell the origin is https://localhost, which no email link
 * can reach, so the app falls back to the public site URL instead.
 * @param configuredUrl - Override for VITE_APP_BASE_URL (defaults to the env var)
 * @param win - Window to read the origin from; null under SSR
 * @param native - Whether the code runs in the app shell (defaults to isNativeApp())
 * @returns Base URL without a trailing slash
 */
export function getAppBaseUrl(
  configuredUrl: string | undefined = getEnv("VITE_APP_BASE_URL"),
  win: Pick<Window, "location"> | null = typeof window === "undefined"
    ? null
    : window,
  native: boolean = isNativeApp(),
): string {
  const configured = (configuredUrl ?? "").trim();
  if (configured.length > 0) {
    return configured.replace(/\/+$/, "");
  }
  if (!native && win?.location?.origin) {
    return win.location.origin;
  }
  return FALLBACK_BASE_URL;
}

/**
 * Where an OAuth provider (Google, Apple) should send the donor back to.
 * The sign-in page opens in the system browser, so inside the app shell the
 * return link must be the app's own scheme (giveprotocol://auth/callback,
 * routed by NativeDeepLinkListener); an https page would leave the donor
 * stranded in the browser. On the website it stays the given path.
 * @param webPath - Path to return to on the website (e.g. "/login")
 * @param native - Whether the code runs in the app shell (defaults to isNativeApp())
 * @returns Absolute redirect URL for signInWithOAuth
 */
export function getOAuthRedirectUrl(
  webPath: string,
  native: boolean = isNativeApp(),
): string {
  if (native) {
    return `${getNativeScheme()}://auth/callback`;
  }
  return `${getAppBaseUrl()}${webPath}`;
}
