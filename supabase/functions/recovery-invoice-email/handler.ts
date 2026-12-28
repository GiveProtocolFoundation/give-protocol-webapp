/**
 * Emailing a recovery invoice to the charity it was issued to.
 * @module recovery-invoice-email/handler
 */

import { HttpError, type JsonBody } from "../_shared/json-endpoint.ts";
import {
  buildInvoiceEmail,
  type InvoiceEmail,
  type RecoveryInvoice,
} from "./email.ts";

/** What the handler needs besides the request */
export interface InvoiceEmailDeps {
  findInvoice: (id: string) => Promise<RecoveryInvoice | null>;
  /** Email address of the charity's account, or null */
  findRecipient: (charityId: string) => Promise<string | null>;
  send: (to: string, email: InvoiceEmail) => Promise<void>;
  markEmailed: (id: string) => Promise<void>;
}

/**
 * Handle a request to email an invoice. Sending it again is allowed.
 * @param deps - Dependencies
 * @param body - Request body with invoiceId
 * @returns Response body
 */
export async function handleInvoiceEmail(
  deps: InvoiceEmailDeps,
  body: JsonBody,
): Promise<JsonBody> {
  if (typeof body.invoiceId !== "string" || body.invoiceId === "") {
    throw new HttpError(400, "invoiceId is required");
  }
  const invoice = await deps.findInvoice(body.invoiceId);
  if (!invoice) throw new HttpError(404, "Invoice not found");
  if (invoice.status !== "issued") {
    throw new HttpError(422, `This invoice is already ${invoice.status}`);
  }

  const to = await deps.findRecipient(invoice.charity_id);
  // Accounts opened with a wallet have a placeholder address without an inbox.
  if (!to || to.endsWith("@wallet.giveprotocol.io")) {
    throw new HttpError(422, "This charity has no email address on its account");
  }

  await deps.send(to, buildInvoiceEmail(invoice));
  await deps.markEmailed(invoice.id);
  return { emailed: true };
}
