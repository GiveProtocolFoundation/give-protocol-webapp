/**
 * Applying Helcim webhook events.
 * @module card-webhook/handler
 *
 * An event carries only the id of a card transaction. The transaction is read
 * from Helcim, so late and repeated events lead to the same records.
 */

import type { FunctionContext } from "../_shared/function-context.ts";
import type { HelcimClient } from "../_shared/helcim-client.ts";
import {
  findHelcimSession,
  INVOICE_PREFIX,
  isPaid,
  readTransaction,
  recordHelcimGift,
  recordHelcimRefund,
  type TransactionSummary,
} from "../_shared/helcim-payment.ts";
import { HttpError } from "../_shared/json-endpoint.ts";
import { verifyHelcimWebhook } from "./verify.ts";

/** What the handler needs besides the request */
export interface WebhookDeps {
  context: FunctionContext;
  getHelcim: () => HelcimClient;
  /** HELCIM_WEBHOOK_VERIFIER_TOKEN */
  verifierToken: string | undefined;
  /** Runs work after the response is sent */
  background: (task: Promise<unknown>) => void;
}

/** Outcome, returned for Helcim's delivery log */
type Outcome = "applied" | "ignored" | "duplicate";

const REFUND_TYPES = ["refund", "reverse"];

/**
 * Read the transaction id of an event
 * @param rawBody - Request body
 * @returns The id, or null for an event about something else
 */
function readEvent(rawBody: string): string | null {
  let event: { id?: unknown; type?: unknown } | null = null;
  try {
    event = JSON.parse(rawBody);
  } catch {
    event = null;
  }
  if (!event) throw new HttpError(400, "Invalid event");
  if (event.type !== "cardTransaction") return null;
  if (!/^\d+$/.test(String(event.id))) throw new HttpError(400, "Invalid id");
  return String(event.id);
}

/**
 * Record a payment that the browser did not confirm
 * @param deps - Dependencies
 * @param payment - Paid transaction
 * @returns Whether it was a gift made on our checkout
 */
async function applyPayment(
  { context, background }: WebhookDeps,
  payment: TransactionSummary,
): Promise<Outcome> {
  const session = await findHelcimSession(context, payment.invoiceNumber);
  if (!session) {
    // An invoice number of ours without a session would be a lost payment.
    if (payment.invoiceNumber?.startsWith(INVOICE_PREFIX)) {
      throw new Error(`No session for paid invoice ${payment.invoiceNumber}`);
    }
    return "ignored";
  }
  const notify = await recordHelcimGift(context, session, payment);
  background(notify());
  return "applied";
}

/**
 * Whether process-refund has already recorded a refund
 * @param context - Database and settings
 * @param refundId - Helcim transaction id of the refund
 * @returns True when it is recorded
 */
async function isRecordedRefund(
  context: FunctionContext,
  refundId: string,
): Promise<boolean> {
  const { data, error } = await context.supabase
    .from("fiat_refunds")
    .select("id")
    .eq("processor", "helcim")
    .eq("processor_refund_id", refundId)
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

/**
 * Record a refund or reversal, wherever it was made
 * @param deps - Dependencies
 * @param refund - Approved refund transaction
 * @returns Outcome
 * @throws When the refund names no gift. Helcim repeats the event, and an admin
 * alert appears when it still fails after an hour.
 */
async function applyRefund(
  { context, background }: WebhookDeps,
  refund: TransactionSummary,
): Promise<Outcome> {
  if (await isRecordedRefund(context, refund.id)) return "duplicate";
  const { invoiceNumber } = refund;
  const notify = invoiceNumber?.startsWith(INVOICE_PREFIX)
    ? await recordHelcimRefund(context, { invoiceNumber }, refund)
    : null;
  if (!notify) {
    throw new Error(
      `Helcim ${refund.type} ${refund.id} names no recorded gift; check it by hand`,
    );
  }
  background(notify());
  return "applied";
}

/**
 * Read a transaction from Helcim and apply it
 * @param deps - Dependencies
 * @param transactionId - Card transaction id
 * @returns Outcome
 */
async function applyTransaction(
  deps: WebhookDeps,
  transactionId: string,
): Promise<Outcome> {
  const transaction = readTransaction(
    await deps.getHelcim().getTransaction(transactionId),
  );
  if (isPaid(transaction)) return applyPayment(deps, transaction);
  return transaction.isApproved && REFUND_TYPES.includes(transaction.type)
    ? applyRefund(deps, transaction)
    : "ignored";
}

/**
 * Handle one webhook delivery
 * @param deps - Dependencies
 * @param req - Incoming request
 * @returns What was done
 * @throws HttpError 401 for a delivery Helcim did not send; any other error
 * makes Helcim try again
 */
export async function handleWebhook(
  deps: WebhookDeps,
  req: Request,
): Promise<Outcome> {
  const { context, verifierToken } = deps;
  if (!verifierToken) {
    throw new HttpError(503, "HELCIM_WEBHOOK_VERIFIER_TOKEN is not set");
  }
  const rawBody = await req.text();
  const id = req.headers.get("webhook-id");
  const verified = await verifyHelcimWebhook(
    verifierToken,
    {
      id,
      timestamp: req.headers.get("webhook-timestamp"),
      signature: req.headers.get("webhook-signature"),
    },
    rawBody,
  );
  if (!verified.ok) throw new HttpError(401, verified.reason);

  const transactionId = readEvent(rawBody);
  if (!transactionId) return "ignored";

  // The table serves both processors; the prefix keeps their ids apart.
  const eventId = `helcim:${id}`;
  const { data: claim, error } = await context.supabase.rpc(
    "claim_paypal_event",
    {
      p_event_id: eventId,
      p_event_type: "cardTransaction",
      p_resource_id: transactionId,
    },
  );
  if (error) throw error;
  if (claim === "done") return "duplicate";
  if (claim !== "claimed") throw new HttpError(503, "Event in progress");

  /**
   * Store the end state of the event
   * @param changes - Columns to set
   */
  async function closeEvent(changes: Record<string, unknown>): Promise<void> {
    const { error: closeError } = await context.supabase
      .from("paypal_webhook_events")
      .update(changes)
      .eq("event_id", eventId);
    if (closeError) throw closeError;
  }

  try {
    const outcome = await applyTransaction(deps, transactionId);
    await closeEvent({
      status: "processed",
      processed_at: new Date().toISOString(),
    });
    return outcome;
  } catch (workError) {
    const message =
      (workError as { message?: string } | null)?.message ?? String(workError);
    await closeEvent({ status: "failed", last_error: message.slice(0, 500) });
    throw workError;
  }
}
