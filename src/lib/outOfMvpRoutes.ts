/**
 * Routes outside the MVP that the Android app hides (Phase 2 spike). The
 * website keeps every route; only the Android build and the app shell hide them.
 */

import { isAndroidBuild, isNativeApp } from "@/lib/platform";

/** Path prefixes hidden in the app: each matches the path itself and below. */
export const OUT_OF_MVP_PATH_PREFIXES: readonly string[] = [
  "/portfolio",
  "/governance",
  "/scheduled-donations",
  "/admin",
];

/**
 * Whether out-of-MVP routes are hidden in this build.
 * @param androidBuild - Built with --mode android (defaults to the Vite mode)
 * @param native - Running in the app shell (defaults to isNativeApp())
 * @returns True in the Android build or the app shell, false on the website
 */
export function hidesOutOfMvpRoutes(
  androidBuild: boolean = isAndroidBuild(),
  native: boolean = isNativeApp(),
): boolean {
  return androidBuild || native;
}

/**
 * Whether a path is one of the out-of-MVP routes.
 * @param pathname - Router pathname
 * @returns True for /portfolio/*, /governance, /scheduled-donations, /admin/*
 */
export function isOutOfMvpPath(pathname: string): boolean {
  return OUT_OF_MVP_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
