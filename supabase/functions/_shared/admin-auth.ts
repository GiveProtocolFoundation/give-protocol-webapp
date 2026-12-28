/**
 * Check that a request comes from an active admin.
 * @module _shared/admin-auth
 */

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { HttpError } from "./json-endpoint.ts";

export interface AdminCaller {
  userId: string;
  /** Database client that acts as the admin */
  client: SupabaseClient;
}

/**
 * Identify the admin who sent a request
 * @param req - Incoming request
 * @returns The admin's user id and a client with their permissions
 * @throws HttpError 401 or 403
 */
export async function identifyAdmin(req: Request): Promise<AdminCaller> {
  const authorization = req.headers.get("Authorization");
  if (!authorization) throw new HttpError(401, "Unauthorized");
  const client = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    },
  );
  const { data } = await client.auth.getUser();
  if (!data.user) throw new HttpError(401, "Unauthorized");
  const { data: isAdmin } = await client.rpc("is_admin_user");
  if (isAdmin !== true) {
    throw new HttpError(403, "Forbidden: admin role required");
  }
  return { userId: data.user.id, client };
}
