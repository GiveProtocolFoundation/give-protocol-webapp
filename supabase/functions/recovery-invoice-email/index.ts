/**
 * Supabase Edge Function: recovery-invoice-email
 * @module recovery-invoice-email
 * @description Admin-only. Emails a recovery invoice (PPA 9.6) to the charity.
 * See ./handler.ts.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { identifyAdmin } from "../_shared/admin-auth.ts";
import { getContext } from "../_shared/function-context.ts";
import { HttpError, serveJson } from "../_shared/json-endpoint.ts";
import type { InvoiceEmail, RecoveryInvoice } from "./email.ts";
import { handleInvoiceEmail, type InvoiceEmailDeps } from "./handler.ts";

const FROM_ADDRESS = "Give Protocol <notifications@giveprotocol.io>";
const REPLY_TO = "info@giveprotocol.io";

/**
 * Send an email through Resend
 * @param to - Recipient
 * @param email - Subject and bodies
 * @throws HttpError when it was not sent
 */
async function sendEmail(to: string, email: InvoiceEmail): Promise<void> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) throw new HttpError(503, "Email is not set up");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      reply_to: REPLY_TO,
      to: [to],
      ...email,
    }),
  });
  if (!response.ok) {
    console.error(`Resend API error ${response.status}:`, await response.text());
    throw new HttpError(502, "Email delivery failed");
  }
}

/**
 * Find an invoice
 * @param admin - Client of the admin, who may list invoices
 * @param id - Invoice id
 * @returns The invoice, or null
 */
async function findInvoice(
  admin: SupabaseClient,
  id: string,
): Promise<RecoveryInvoice | null> {
  const { data, error } = await admin
    .rpc("list_recovery_invoices")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as RecoveryInvoice | null;
}

/**
 * Find the email address of a charity's account
 * @param service - Client with the service role
 * @param charityId - Charity profiles.id
 * @returns Address, or null when the account has none
 */
async function findRecipient(
  service: SupabaseClient,
  charityId: string,
): Promise<string | null> {
  const { data: profile, error } = await service
    .from("profiles")
    .select("user_id")
    .eq("id", charityId)
    .single();
  if (error) throw error;
  const { data, error: userError } = await service.auth.admin.getUserById(
    profile.user_id,
  );
  if (userError) throw userError;
  return data.user.email ?? null;
}

/**
 * Record that an invoice was emailed
 * @param service - Client with the service role
 * @param id - Invoice id
 */
async function markEmailed(service: SupabaseClient, id: string): Promise<void> {
  const { error } = await service
    .from("recovery_invoices")
    .update({ emailed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/**
 * Connect the handler to the database and the email service
 * @param admin - Client of the admin, who may list invoices
 * @param service - Client with the service role
 * @returns Handler dependencies
 */
function buildDeps(
  admin: SupabaseClient,
  service: SupabaseClient,
): InvoiceEmailDeps {
  return {
    findInvoice: (id) => findInvoice(admin, id),
    findRecipient: (charityId) => findRecipient(service, charityId),
    send: sendEmail,
    markEmailed: (id) => markEmailed(service, id),
  };
}

serve((req: Request) =>
  serveJson(req, async (body) => {
    const { client } = await identifyAdmin(req);
    return handleInvoiceEmail(buildDeps(client, getContext().supabase), body);
  }),
);
