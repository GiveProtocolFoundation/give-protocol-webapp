/**
 * The donor's sign-in, which this page shares with the app. Supabase's own
 * library is not used here because it contains wallet code, which the payment
 * page must not load.
 */
import { request } from "./api";
import type { CheckoutConfig } from "./config";

/** Placeholder addresses of accounts made with a wallet; nobody reads them */
const WALLET_EMAIL_DOMAIN = "@wallet.giveprotocol.io";
/** Renew tokens that would end while the donor fills in the form */
const MARGIN_SECONDS = 15 * 60;

/** The signed-in donor */
export interface Donor {
  accessToken: string;
  name: string;
  email: string;
}

/** The parts of the stored session that this page uses */
interface Session {
  access_token: string;
  refresh_token: string;
  /** Seconds since 1970 */
  expires_at: number;
  user: { email?: string; user_metadata?: Record<string, unknown> };
}

/**
 * Read the stored session
 * @param key - Storage key
 * @returns The session, or null for a guest
 */
function readSession(key: string): Session | null {
  const session = JSON.parse(localStorage.getItem(key) ?? "null");
  return session?.access_token && session.user ? session : null;
}

/**
 * Whether the token lasts long enough
 * @param session - Session
 * @returns True when it does not need renewing
 */
function isFresh(session: Session): boolean {
  return session.expires_at - Date.now() / 1000 > MARGIN_SECONDS;
}

/**
 * Renew the session and store it for the app, unless another tab just did
 * @param config - Settings
 * @param key - Storage key
 * @returns The new session, or null when the donor has signed out
 */
async function renewSession(
  config: CheckoutConfig,
  key: string,
): Promise<Session | null> {
  const session = readSession(key);
  if (!session || isFresh(session)) return session;
  const renewed = await request<Session>(
    config,
    "/auth/v1/token?grant_type=refresh_token",
    {
      method: "POST",
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    },
  );
  localStorage.setItem(key, JSON.stringify(renewed));
  return renewed;
}

/**
 * Get a session that lasts long enough
 * @param config - Settings
 * @returns The session, or null for a guest
 */
async function getSession(config: CheckoutConfig): Promise<Session | null> {
  // The names supabase-js gives to its stored session and to its lock.
  const [project] = new URL(config.supabaseUrl).hostname.split(".");
  const key = `sb-${project}-auth-token`;
  const session = readSession(key);
  if (!session || isFresh(session)) return session;
  /** Runs while no other tab renews the session */
  const renew = (): Promise<Session | null> => renewSession(config, key);
  return navigator.locks
    ? await navigator.locks.request(`lock:${key}`, renew)
    : await renew();
}

/**
 * Find the signed-in donor
 * @param config - Settings
 * @returns The donor, or null for a guest
 */
export async function findDonor(config: CheckoutConfig): Promise<Donor | null> {
  try {
    const session = await getSession(config);
    if (!session) return null;
    const { email = "", user_metadata: details = {} } = session.user;
    const name = details.full_name ?? details.name;
    return {
      accessToken: session.access_token,
      name: typeof name === "string" ? name : "",
      email: email.endsWith(WALLET_EMAIL_DOMAIN) ? "" : email,
    };
  } catch {
    // Without storage or a valid session the donor can still give as a guest.
    return null;
  }
}
