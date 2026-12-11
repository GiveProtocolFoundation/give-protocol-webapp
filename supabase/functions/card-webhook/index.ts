/**
 * Supabase Edge Function: card-webhook
 * @module card-webhook
 * @description Public alias for helcim-webhook. Helcim's webhook dashboard
 * rejects delivery URLs containing the word "helcim", so card processor
 * webhooks are delivered to /functions/v1/card-webhook.
 */
import "../helcim-webhook/index.ts";
