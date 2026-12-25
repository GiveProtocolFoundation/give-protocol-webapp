/**
 * Who may use which pii-crypto operation.
 * @module pii-crypto/access
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { isSameSecret } from "../_shared/secure-token.ts";

export interface Refusal {
  status: number;
  error: string;
}

/**
 * Read who is calling. The Supabase client sends a new-style service-role key
 * only as `apikey`, without an Authorization header.
 * @param req - Incoming request
 * @returns Bearer token, or else the API key; empty when there is neither
 */
export function readToken(req: Request): string {
  const bearer = req.headers.get("Authorization")?.replace("Bearer ", "");
  return bearer || (req.headers.get("apikey") ?? "");
}

/**
 * Check a caller. Only our own functions, which hold the service-role key, may
 * decrypt. Encrypting and hashing need a signed-in person.
 * @param supabase - Service-role client
 * @param serviceKey - Service-role key
 * @param token - What the caller sent, from readToken
 * @param operation - Requested operation
 * @returns Null when allowed, otherwise why not
 */
export async function checkAccess(
  supabase: SupabaseClient,
  serviceKey: string,
  token: string,
  operation: string,
): Promise<Refusal | null> {
  if (operation === "decrypt") {
    return isSameSecret(token, serviceKey)
      ? null
      : { status: 403, error: "Decrypt requires service-role authorization" };
  }
  const { data, error } = await supabase.auth.getUser(token);
  return error || !data.user
    ? { status: 401, error: "Authentication required" }
    : null;
}
