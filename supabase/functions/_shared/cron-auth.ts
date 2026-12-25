/**
 * Who may start a scheduled function.
 * @module _shared/cron-auth
 */

import { isSameSecret } from "./secure-token.ts";

/**
 * Whether a request comes from the scheduler or an operator
 * @param req - Incoming request
 * @param serviceKey - Service-role key
 * @returns True when it carries the cron secret or the service-role key
 */
export function isScheduledCall(req: Request, serviceKey: string): boolean {
  const cronSecret = Deno.env.get("CRON_SHARED_SECRET");
  const fromCron = req.headers.get("x-cron-secret") ?? "";
  const bearer = req.headers.get("Authorization") ?? "";
  return (
    (Boolean(cronSecret) && isSameSecret(fromCron, cronSecret ?? "")) ||
    isSameSecret(bearer, `Bearer ${serviceKey}`)
  );
}
