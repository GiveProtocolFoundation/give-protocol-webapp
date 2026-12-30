/**
 * What the payment functions need from their environment.
 * @module _shared/function-context
 */

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { createHelcimClient, type HelcimClient } from "./helcim-client.ts";
import { HttpError } from "./json-endpoint.ts";
import { createPayPalClient, type PayPalClient } from "./paypal-client.ts";

export interface FunctionContext {
  supabase: SupabaseClient;
  supabaseUrl: string;
  serviceKey: string;
}

let paypal: PayPalClient | null = null;

/**
 * Read a required setting
 * @param name - Environment variable
 * @returns Its value
 * @throws HttpError 503 when it is missing
 */
function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    console.error(`${name} is not configured`);
    throw new HttpError(503, "Card giving is temporarily unavailable");
  }
  return value;
}

/**
 * Connect to the database with the service role
 * @returns Client and settings
 */
export function getContext(): FunctionContext {
  const supabaseUrl = requireEnv("SUPABASE_URL");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  return {
    supabase: createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    supabaseUrl,
    serviceKey,
  };
}

/**
 * Create a Helcim client
 * @returns Helcim client
 */
export function getHelcim(): HelcimClient {
  return createHelcimClient(requireEnv("HELCIM_API_TOKEN"));
}

/**
 * Get this instance's PayPal client
 * @returns PayPal client
 */
export function getPayPal(): PayPalClient {
  paypal ??= createPayPalClient({
    clientId: requireEnv("PAYPAL_CLIENT_ID"),
    clientSecret: requireEnv("PAYPAL_CLIENT_SECRET"),
    mode: Deno.env.get("PAYPAL_MODE"),
  });
  return paypal;
}

/**
 * Keep the function alive until a task finishes, without delaying the answer
 * @param task - Work to finish after responding
 */
export function runInBackground(task: Promise<unknown>): void {
  const runtime = (
    globalThis as {
      EdgeRuntime?: { waitUntil: (work: Promise<unknown>) => void };
    }
  ).EdgeRuntime;
  runtime?.waitUntil(task);
}
