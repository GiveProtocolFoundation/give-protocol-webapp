/**
 * Attempt limits against card testing, counted in the database so that every
 * function instance shares them.
 * @module _shared/payment-rate-limit
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { HttpError } from "./json-endpoint.ts";
import { extractClientIp } from "./rate-limit.ts";
import { hmacHex } from "./secure-token.ts";

const WINDOW_SECONDS = 600;

/**
 * Count one attempt and stop the request when there were too many
 * @param supabase - Service-role client
 * @param req - Incoming request
 * @param action - What is being limited, such as "create"
 * @param max - Attempts allowed per IP address in ten minutes
 * @param secret - Key for hashing the IP address
 * @throws HttpError 429 when the limit is reached
 */
export async function limitAttempts(
  supabase: SupabaseClient,
  req: Request,
  action: string,
  max: number,
  secret: string,
): Promise<void> {
  const ipHash = await hmacHex(secret, extractClientIp(req));
  const { data: waitSeconds, error } = await supabase.rpc(
    "hit_payment_rate_limit",
    {
      p_key: `${action}:${ipHash}`,
      p_max: max,
      p_window_seconds: WINDOW_SECONDS,
    },
  );
  if (error) throw error;
  if (waitSeconds > 0) {
    throw new HttpError(429, "Too many attempts. Please try again shortly.", {
      "Retry-After": String(waitSeconds),
    });
  }
}
