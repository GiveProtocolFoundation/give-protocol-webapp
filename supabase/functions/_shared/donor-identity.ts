/**
 * Who is giving. The donor id always comes from the verified sign-in token.
 * @module _shared/donor-identity
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { HttpError, type JsonBody } from "./json-endpoint.ts";

/** A signed-in donor */
export interface DonorAccount {
  /** profiles.id */
  id: string;
  name: string | null;
  /** Sign-in email; null when the account has no real inbox */
  email: string | null;
}

const WALLET_EMAIL_DOMAIN = "@wallet.giveprotocol.io";

/**
 * Reject requests that try to name the donor themselves
 * @param body - Request body
 */
export function rejectClientDonorId(body: JsonBody): void {
  if ("donorId" in body || "donor_id" in body) {
    throw new HttpError(400, "donorId is not accepted; sign in instead");
  }
}

/**
 * Whether a bearer token belongs to a user rather than being the public key
 * @param token - Bearer token
 * @returns True for a user's sign-in token
 */
export function isUserToken(token: string): boolean {
  const payload = token.split(".")[1];
  if (!payload) return false;
  try {
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    return (JSON.parse(json) as { role?: string }).role === "authenticated";
  } catch {
    return false;
  }
}

/**
 * Hide a sign-in email that is only a placeholder for a wallet
 * @param email - Email of the account
 * @returns The email, or null when nobody reads it
 */
function realEmail(email: string | undefined): string | null {
  return email && !email.endsWith(WALLET_EMAIL_DOMAIN) ? email : null;
}

/**
 * Identify the donor of a request
 * @param supabase - Service-role client
 * @param req - Incoming request
 * @returns The signed-in donor, or null for a guest
 * @throws HttpError 401 when a sign-in token is present but not valid, so that
 * a signed-in gift is never silently recorded as a guest gift
 */
export async function identifyDonor(
  supabase: SupabaseClient,
  req: Request,
): Promise<DonorAccount | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!isUserToken(token)) return null;

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    throw new HttpError(401, "Your session has expired. Please sign in again.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, name")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new HttpError(403, "Donor profile not found");

  return {
    id: profile.id,
    name: profile.name ?? null,
    email: realEmail(data.user.email),
  };
}

/**
 * Load a donor whose id was verified earlier, when the app created the link
 * @param supabase - Service-role client
 * @param donorId - profiles.id
 * @returns The donor
 * @throws HttpError 403 when the account no longer exists
 */
export async function loadDonor(
  supabase: SupabaseClient,
  donorId: string,
): Promise<DonorAccount> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, name, user_id")
    .eq("id", donorId)
    .maybeSingle();
  if (error) throw error;
  if (!profile) throw new HttpError(403, "Donor profile not found");

  const { data } = await supabase.auth.admin.getUserById(profile.user_id);
  return {
    id: profile.id,
    name: profile.name ?? null,
    email: realEmail(data.user?.email),
  };
}

/**
 * Shorten an email so that the donor recognises it and others learn little
 * @param email - Full email
 * @returns For example "r•••@example.com"
 */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}
