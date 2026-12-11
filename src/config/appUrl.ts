import { getEnv } from "@/config/env";

const FALLBACK_BASE_URL = "https://giveprotocol.io";

/**
 * Base URL used to build auth redirect links (email confirmation, magic link,
 * password reset, OAuth). An app shell sets VITE_APP_BASE_URL so links return to
 * the app; on the website it stays the current origin.
 * @param configuredUrl - Override for VITE_APP_BASE_URL (defaults to the env var)
 * @param win - Window to read the origin from; null under SSR
 * @returns Base URL without a trailing slash
 */
export function getAppBaseUrl(
  configuredUrl: string | undefined = getEnv("VITE_APP_BASE_URL"),
  win: Pick<Window, "location"> | null = typeof window === "undefined"
    ? null
    : window,
): string {
  const configured = (configuredUrl ?? "").trim();
  if (configured.length > 0) {
    return configured.replace(/\/+$/, "");
  }
  if (win?.location?.origin) {
    return win.location.origin;
  }
  return FALLBACK_BASE_URL;
}
