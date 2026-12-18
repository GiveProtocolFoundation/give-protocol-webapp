/**
 * Supabase Auth Send Email Hook — replaces SMTP with Resend API.
 *
 * GoTrue calls this edge function instead of connecting to an SMTP server.
 * Receives user + email_data (token, type), renders the branded template,
 * sends via Resend HTTP API, and returns success to GoTrue.
 *
 * @module send-email-hook
 * @version 2
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { Webhook } from "npm:standardwebhooks@1.0.0";
import { gpfLogoImg } from "../_shared/email-brand.ts";

const SITE_URL = "https://giveprotocol.io";
const FROM_EMAIL = "Give Protocol <support@giveprotocol.io>";

function getWebhookSecret(): string | null {
  const raw = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  if (!raw) return null;
  return raw.replace("v1,whsec_", "");
}

interface HookPayload {
  user: {
    id: string;
    email: string;
    user_metadata?: Record<string, unknown>;
  };
  email_data: {
    token: string;
    token_hash: string;
    redirect_to: string;
    email_action_type: string;
    site_url: string;
    token_new?: string;
    token_hash_new?: string;
  };
}

interface EmailConfig {
  subject: string;
  heading: string;
  body: string;
  buttonText: string;
  note: string;
}

function getEmailConfig(actionType: string): EmailConfig {
  switch (actionType) {
    case "signup":
      return {
        subject: "Confirm your email — Give Protocol",
        heading: "Confirm your email address",
        body: "Welcome to Give Protocol. To complete your account registration and start participating in our global philanthropy ecosystem, please verify your email address by clicking the button below:",
        buttonText: "Confirm Email Address",
        note: "For security, this link will expire shortly. If you did not initiate this request, you can safely ignore this email.",
      };
    case "recovery":
      return {
        subject: "Reset your password — Give Protocol",
        heading: "Reset your password",
        body: "We received a request to reset the password for your Give Protocol account. Click the button below to choose a new password:",
        buttonText: "Reset Password",
        note: "This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email — your password will remain unchanged.",
      };
    case "invite":
      return {
        subject: "You've been invited to Give Protocol",
        heading: "You're invited",
        body: "You've been invited to join Give Protocol. Click the button below to accept your invitation and set up your account:",
        buttonText: "Accept Invitation",
        note: "This invitation link will expire shortly. If you were not expecting this invitation, you can safely ignore this email.",
      };
    case "magiclink":
      return {
        subject: "Your sign-in link — Give Protocol",
        heading: "Sign in to Give Protocol",
        body: "Click the button below to sign in to your Give Protocol account. No password needed:",
        buttonText: "Sign In",
        note: "This link expires in a few minutes and can only be used once. If you didn't request this link, you can safely ignore this email.",
      };
    case "email_change":
      return {
        subject: "Confirm your new email — Give Protocol",
        heading: "Confirm your new email address",
        body: "You requested to change the email address on your Give Protocol account. Click the button below to confirm your new email:",
        buttonText: "Confirm New Email",
        note: "If you did not request this change, please secure your account immediately.",
      };
    case "reauthentication":
      return {
        subject: "Confirm your identity — Give Protocol",
        heading: "Confirm your identity",
        body: "To proceed with the security-sensitive action you requested, please confirm your identity by clicking the button below:",
        buttonText: "Confirm Identity",
        note: "This code expires shortly. If you did not initiate this request, please secure your account immediately.",
      };
    default:
      return {
        subject: "Give Protocol notification",
        heading: "Action required",
        body: "Please click the button below to continue:",
        buttonText: "Continue",
        note: "If you did not initiate this request, you can safely ignore this email.",
      };
  }
}

function buildConfirmationUrl(emailData: HookPayload["email_data"]): string {
  // GoTrue's hook payload can hand back site_url pointing at the Supabase API
  // host (VITE_SUPABASE_URL) instead of the app's own domain, which produces
  // a confirm link the browser can't hit directly (no apikey attached). Always
  // build off our known app domain instead of trusting emailData.site_url.
  const base = SITE_URL.replace(/\/$/, "");
  const params = new URLSearchParams({
    token_hash: emailData.token_hash,
    type: emailData.email_action_type,
  });
  if (emailData.redirect_to) {
    params.set("next", emailData.redirect_to);
  }
  return `${base}/auth/confirm?${params.toString()}`;
}

function renderEmail(config: EmailConfig, confirmUrl: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${config.subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f9fafb; color: #111827; margin: 0; padding: 0; }
    .wrapper { width: 100%; padding: 40px 0; background-color: #f9fafb; }
    .container { max-width: 540px; margin: 0 auto; background: #ffffff; padding: 32px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); border: 1px solid #e5e7eb; }
    .logo { margin-bottom: 24px; }
    h1 { font-size: 22px; font-weight: 600; color: #111827; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 15px; line-height: 1.6; color: #4b5563; margin-top: 0; margin-bottom: 20px; }
    .btn-container { margin: 28px 0; text-align: left; }
    .button { background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 12px 24px; font-size: 15px; font-weight: 500; border-radius: 6px; display: inline-block; }
    .fallback { font-size: 13px; color: #6b7280; word-break: break-all; margin-top: 24px; padding-top: 20px; border-top: 1px solid #e5e7eb; }
    .footer { font-size: 12px; color: #9ca3af; margin-top: 32px; text-align: left; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="container">
      <div class="logo">${gpfLogoImg(64)}</div>
      <h1>${config.heading}</h1>
      <p>${config.body}</p>
      <div class="btn-container">
        <a href="${confirmUrl}" class="button">${config.buttonText}</a>
      </div>
      <p style="font-size: 14px; color: #6b7280;"><em>${config.note}</em></p>
      <div class="fallback">
        If the button above doesn't work, copy and paste this URL into your browser:<br>
        <a href="${confirmUrl}" style="color: #2563eb;">${confirmUrl}</a>
      </div>
      <div class="footer">
        &copy; 2026 Give Protocol Foundation. All rights reserved.<br>
        This is an automated transactional email regarding your account.
      </div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Build a GoTrue hook error response.
 *
 * @param {string} message - Operator-facing reason the send failed.
 * @param {number} httpCode - HTTP status GoTrue should report.
 * @returns {Response} JSON error response in GoTrue's hook error format.
 */
function hookError(message: string, httpCode: number): Response {
  console.error("send-email-hook:", message);
  return new Response(
    JSON.stringify({ error: { http_code: httpCode, message } }),
    { status: httpCode, headers: { "Content-Type": "application/json" } },
  );
}

serve(async (req: Request) => {
  try {
    if (req.method !== "POST") {
      return hookError("Method not allowed", 405);
    }

    const webhookSecret = getWebhookSecret();
    if (!webhookSecret) {
      console.error(
        "send-email-hook: SEND_EMAIL_HOOK_SECRET is not set — refusing to process request",
      );
      return hookError("SEND_EMAIL_HOOK_SECRET not set — cannot verify requests", 500);
    }

    const rawBody = await req.text();
    console.log(
      "send-email-hook: received request, body length:",
      rawBody.length,
    );

    const headers = Object.fromEntries(req.headers.entries());

    let payload: HookPayload;
    try {
      const verifier = new Webhook(webhookSecret);
      payload = verifier.verify(rawBody, headers) as HookPayload;
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return hookError("Unauthorized", 401);
    }

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      return hookError("RESEND_API_KEY not set — cannot send email", 500);
    }

    const userEmail = payload?.user?.email;
    const actionType = payload?.email_data?.email_action_type;

    if (!userEmail || !actionType) {
      return hookError(
        "missing user.email or email_data.email_action_type",
        400,
      );
    }

    const config = getEmailConfig(actionType);
    const confirmUrl = buildConfirmationUrl(payload.email_data);
    const html = renderEmail(config, confirmUrl);

    // GoTrue runs the Send Email hook inside the signup transaction with a
    // hard 5s HTTP budget ("hook_timeout" / issue #733). Sending via Resend
    // synchronously can exceed that on an edge-function cold start or a slow
    // Resend response, which aborts a real user's signup with HTTP 422 even
    // though the app code and the /auth/confirm link are fine. Return success
    // to GoTrue immediately and finish the send in the background:
    // EdgeRuntime.waitUntil keeps the isolate alive until the Resend call
    // completes, without blocking the response.
    const sendEmail = async (): Promise<void> => {
      try {
        console.log(
          "send-email-hook: sending",
          actionType,
          "email to",
          userEmail,
        );

        const resendRes = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: FROM_EMAIL,
            to: userEmail,
            subject: config.subject,
            html,
          }),
        });

        if (!resendRes.ok) {
          const errBody = await resendRes.text();
          throw new Error(`Resend API error ${resendRes.status}: ${errBody}`);
        }

        const result = await resendRes.json();
        console.log(
          "send-email-hook: sent successfully, Resend ID:",
          result.id,
        );
      } catch (err) {
        // GoTrue has already returned success at this point, so this cannot
        // fail the signup. Log loudly so an email outage (bad key, quota,
        // network) is still visible in edge-function logs instead of silently
        // dropping confirmation emails.
        console.error("send-email-hook: background send failed:", err);
      }
    };

    EdgeRuntime.waitUntil(sendEmail());

    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return hookError(`unexpected error: ${String(err)}`, 500);
  }
});
