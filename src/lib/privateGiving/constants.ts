/**
 * Settings of the private giving records feature.
 * @module lib/privateGiving/constants
 */

import { ENV } from "@/config/env";

/** Route of the page */
export const PRIVATE_GIVING_PATH = "/give-dashboard/private-records";

/**
 * Whether dev-only local preview mode is active (uses localStorage instead of
 * Supabase so the page can be tested before the migration is applied).
 */
export const IS_PRIVATE_GIVING_DEV_PREVIEW = Boolean(
  ENV.PRIVATE_GIVING_DEV_PREVIEW,
);

/** Placeholder user id used when no account is signed in during dev preview */
export const DEV_PREVIEW_USER_ID = "00000000-0000-4000-8000-000000000001";

/**
 * Whether a path is the private giving page, where no analytics may load and
 * Sentry must not receive breadcrumbs
 * @param pathname - Path to check
 * @returns True on the private giving page
 */
export function isPrivateGivingPath(
  pathname: string | null | undefined,
): boolean {
  return Boolean(pathname?.startsWith(PRIVATE_GIVING_PATH));
}
