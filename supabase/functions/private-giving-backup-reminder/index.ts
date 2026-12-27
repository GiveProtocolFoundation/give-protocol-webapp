/**
 * Supabase Edge Function: private-giving-backup-reminder
 * @module private-giving-backup-reminder
 * @description Daily, emails donors who keep private giving records and have
 * no recent backup: once after their first records, and each January after the
 * tax year closes. The email carries no record content. Started by pg_cron.
 *
 * Accepts x-cron-secret equal to CRON_SHARED_SECRET, or the service-role key as
 * a bearer token for a manual run.
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { isScheduledCall } from "../_shared/cron-auth.ts";
import { gpfBrandHeader } from "../_shared/email-brand.ts";
import { getContext } from "../_shared/function-context.ts";
import { runReminders, type ReminderEmail } from "./handler.ts";

const FROM_ADDRESS = "Give Protocol <notifications@giveprotocol.io>";
const REPLY_TO = "info@giveprotocol.io";

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  try {
    const { supabase, serviceKey } = getContext();
    if (!isScheduledCall(req, serviceKey)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      console.warn("RESEND_API_KEY not configured; skipping backup reminders");
      return Response.json({ skipped: true });
    }
    const send = async (email: ReminderEmail) => {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: FROM_ADDRESS,
          reply_to: REPLY_TO,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
      });
      if (!response.ok) throw new Error(`Resend ${response.status}`);
    };
    const run = await runReminders(supabase, send, gpfBrandHeader());
    return Response.json(run);
  } catch (error) {
    console.error("Backup reminder run failed:", error instanceof Error ? error.message : error);
    return Response.json({ error: "Run failed" }, { status: 500 });
  }
});
