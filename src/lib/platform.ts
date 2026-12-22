/**
 * Platform detection for the Capacitor app shell (Android spike).
 * Every native-only code path checks isNativeApp(), so the website keeps its
 * current behaviour. Safe under SSR and in Jest, where it reports "not native".
 */

import { Capacitor } from "@capacitor/core";
import { getEnv } from "@/config/env";

/** Public site URL the app uses wherever the website would use its own origin. */
export const NATIVE_APP_SITE_URL = "https://giveprotocol.io";

/** Fallback custom URL scheme of the Android app (giveprotocol://). */
const DEFAULT_NATIVE_SCHEME = "giveprotocol";

/** The part of the Capacitor global this module reads; injectable for tests. */
export interface CapacitorPlatformInfo {
  isNativePlatform: () => boolean;
  getPlatform: () => string;
}

/** Native platforms the app shell can report. */
export type NativePlatform = "android" | "ios";

/**
 * Whether the code runs inside the Capacitor app shell, not a browser.
 * @param capacitor - Capacitor runtime (defaults to @capacitor/core)
 * @returns True only inside the native app
 */
export function isNativeApp(
  capacitor: CapacitorPlatformInfo | undefined = Capacitor,
): boolean {
  if (typeof window === "undefined" || !capacitor) return false;
  try {
    return capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * The native platform the app shell runs on.
 * @param capacitor - Capacitor runtime (defaults to @capacitor/core)
 * @returns "android" or "ios" inside the app, null on the website
 */
export function nativePlatform(
  capacitor: CapacitorPlatformInfo | undefined = Capacitor,
): NativePlatform | null {
  if (!isNativeApp(capacitor) || !capacitor) return null;
  const platform = capacitor.getPlatform();
  return platform === "android" || platform === "ios" ? platform : null;
}

/**
 * Whether this bundle was built with `vite build --mode android`.
 * @param mode - Vite mode (defaults to import.meta.env.MODE)
 * @returns True for the Android app build
 */
export function isAndroidBuild(
  mode: string | undefined = getEnv("MODE"),
): boolean {
  return mode === "android";
}

/**
 * Custom URL scheme of the app, from VITE_NATIVE_SCHEME.
 * @param configured - Override for VITE_NATIVE_SCHEME
 * @returns Scheme without "://", e.g. "giveprotocol"
 */
export function getNativeScheme(
  configured: string | undefined = getEnv("VITE_NATIVE_SCHEME"),
): string {
  const scheme = (configured ?? "").trim().replace(/:\/*$/, "");
  return scheme.length > 0 ? scheme : DEFAULT_NATIVE_SCHEME;
}
