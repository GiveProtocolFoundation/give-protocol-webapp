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
 * Check a caller. Only our own functions, which hold the service-role key, may
 * decrypt. Encrypting and hashing need a signed-in person.
 * @param supabase - Service-role client
 * @param serviceKey - Service-role key
 * @param token - Bearer token of the caller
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
