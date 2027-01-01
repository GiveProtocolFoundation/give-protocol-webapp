/**
 * Supabase Edge Function: charity-contact-change
 *
 * Changes a charity's authorized representative or second contact behind the
 * 72-hour hold (PPA v3.1 sections 3.7 and 4.3).
 *
 *  - { action: "request", contact, name, email, phone? } — signed-in charity
 *  - { action: "confirm", token } — link emailed to the new contact
 *  - { action: "cancel", token } — link emailed to the current contacts
 *  - { action: "cancel", contact } — signed-in charity
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import {
  cancelContactChangeByToken,
  cancelOwnContactChange,
  confirmContactChange,
  parseNewContact,
  requestContactChange,
  type Requester,
} from "../_shared/charity-contact-change.ts";
import type { ContactEmailEnv } from "../_shared/charity-contact-emails.ts";
import {
  HttpError,
  type JsonBody,
  serveJson,
} from "../_shared/json-endpoint.ts";

/**
 * Read a required environment variable.
 * @param name - Variable name
 * @returns Its value
 */
function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/**
 * Identify the signed-in account.
 * @param client - Service-role client
 * @param req - Incoming request
 * @returns The account
 * @throws HttpError when nobody is signed in
 */
async function requireUser(
  client: SupabaseClient,
  req: Request,
): Promise<Requester> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  if (!jwt) throw new HttpError(401, "Unauthorized");
  const { data, error } = await client.auth.getUser(jwt);
  if (error || !data.user) throw new HttpError(401, "Unauthorized");
  return { id: data.user.id, email: data.user.email ?? null };
}

/**
 * Handle one request.
 * @param body - Request body
 * @param req - Incoming request
 * @returns Response body
 */
async function handle(body: JsonBody, req: Request): Promise<JsonBody> {
  const env: ContactEmailEnv = {
    resendApiKey: requireEnv("RESEND_API_KEY"),
    resendFromEmail: Deno.env.get("RESEND_FROM_EMAIL") ?? undefined,
    publicAppUrl: Deno.env.get("PUBLIC_APP_URL") ?? "https://giveprotocol.io",
  };
  const client = createClient(
    requireEnv("SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  if (body.action === "confirm") {
    const textConsent = body.textConsent === true;
    return {
      ...(await confirmContactChange(client, env, body.token, textConsent)),
    };
  }
  if (body.action === "cancel" && body.token !== undefined) {
    await cancelContactChangeByToken(client, env, body.token);
    return {};
  }
  const requester = await requireUser(client, req);
  if (body.action === "cancel") {
    await cancelOwnContactChange(client, env, requester, body.contact);
    return {};
  }
  if (body.action === "request") {
    await requestContactChange(client, env, requester, parseNewContact(body));
    return {};
  }
  throw new HttpError(400, "Unknown action");
}

serve((req: Request) => serveJson(req, handle));
