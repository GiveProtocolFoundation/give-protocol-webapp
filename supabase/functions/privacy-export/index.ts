/**
 * Supabase Edge Function: privacy-export
 * @module privacy-export
 * @description Lets a signed-in person download everything we store about them
 * (GDPR Art. 20).
 *
 *   POST /privacy-export      makes the file and returns a link to it
 *   GET  /privacy-export/:id  returns the state of a request, with a new link
 *
 * Links and files last 24 hours; gdpr-erasure-cron deletes old files. A person
 * can ask again once the link has expired.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getContext } from "../_shared/function-context.ts";
import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import { createExport, getExport } from "./handler.ts";

const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control": "no-store",
};

/**
 * Answer a request from the settings page
 * @param req - Incoming request
 * @returns Status and body of the response
 * @throws HttpError when the caller is not signed in or the route is unknown
 */
async function answer(
  req: Request,
): Promise<{ status: number; body: JsonBody }> {
  const { supabase } = getContext();
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data } = await supabase.auth.getUser(token);
  if (!data.user) throw new HttpError(401, "Please sign in to continue.");

  const [, requestId] =
    /\/privacy-export\/([0-9a-f-]{36})$/.exec(new URL(req.url).pathname) ?? [];
  if (req.method === "POST") return createExport(supabase, data.user.id);
  if (req.method === "GET" && requestId) {
    return {
      status: 200,
      body: await getExport(supabase, data.user.id, requestId),
    };
  }
  throw new HttpError(405, "Method not allowed");
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: HEADERS });
  try {
    const { status, body } = await answer(req);
    return Response.json(body, { status, headers: HEADERS });
  } catch (error) {
    const known = error instanceof HttpError ? error : null;
    if (!known) console.error("Export failed:", error);
    return Response.json(
      { error: known?.message ?? "Something went wrong. Please try again." },
      { status: known?.status ?? 500, headers: HEADERS },
    );
  }
});
