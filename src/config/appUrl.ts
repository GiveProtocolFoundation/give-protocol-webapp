import { getEnv } from "@/config/env";
import { isNativeApp } from "@/lib/platform";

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
