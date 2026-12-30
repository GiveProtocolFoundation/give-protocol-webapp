/**
 * Settings of the private giving records feature.
 * @module lib/privateGiving/constants
 */

import { ENV } from "@/config/env";

/** Route of the donor dashboard */
export const GIVE_DASHBOARD_PATH = "/give-dashboard";

/** Route of the dedicated private giving records page */
export const PRIVATE_GIVING_PATH = "/give-dashboard/private-records";

/** Alternate donor route prefix guarded against analytics and error-tracking leaks */
export const DONOR_PRIVATE_GIVING_PATH = "/donor/private-giving";

/**
 * Whether the optional TypeSafe/Jev redacted receipt helper is enabled.
 * Off by default until DPA, input-retention, and regional processing are verified.
 * @returns True only when VITE_ENABLE_PRIVATE_GIVING_JEV is explicitly "true"
 */
export function isPrivateGivingJevEnabled(): boolean {
  return Boolean(ENV.ENABLE_PRIVATE_GIVING_JEV);
}

/**
 * Whether dev-only local preview mode is active (uses localStorage instead of
 * Supabase so the page can be tested before the migration is applied).
 */
export const IS_PRIVATE_GIVING_DEV_PREVIEW = Boolean(
  ENV.PRIVATE_GIVING_DEV_PREVIEW,
);

/** Placeholder user id used when no account is signed in during dev preview */
export const DEV_PREVIEW_USER_ID = "00000000-0000-4000-8000-000000000001";

let privateRecordsActiveInMemory = false;

/**
 * Mark whether decrypted private giving records are currently held in browser
 * memory (for example in the unified Give Dashboard contributions table).
 * @param active - True while unlocked private records are mounted
 */
export function setPrivateRecordsActiveInMemory(active: boolean): void {
  privateRecordsActiveInMemory = active;
}

/**
 * Whether decrypted private giving records are currently held in browser memory
 * @returns True while unlocked private records are mounted
 */
export function hasPrivateRecordsActiveInMemory(): boolean {
  return privateRecordsActiveInMemory;
}

/**
 * Whether a path renders private giving records, where no analytics may load
 * and Sentry must not receive breadcrumbs or unscrubbed error payloads
 * @param pathname - Path to check
 * @returns True on the private giving page or an active unified dashboard
 */
export function isPrivateGivingPath(
  pathname: string | null | undefined,
): boolean {
  if (
    pathname?.startsWith(PRIVATE_GIVING_PATH) ||
    pathname?.startsWith(DONOR_PRIVATE_GIVING_PATH)
  ) {
    return true;
  }
  if (privateRecordsActiveInMemory) {
    return true;
  }
  const onGiveDashboard =
    pathname === GIVE_DASHBOARD_PATH || pathname === `${GIVE_DASHBOARD_PATH}/`;
  return Boolean(ENV.ENABLE_PRIVATE_GIVING_RECORDS) && onGiveDashboard;
}
