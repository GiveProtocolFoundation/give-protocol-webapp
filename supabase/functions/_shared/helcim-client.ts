/**
 * The parts of Helcim's API that card gifts use.
 * @module _shared/helcim-client
 * @see https://devdocs.helcim.com
 */

const API = "https://api.helcim.com/v2";
const TIMEOUT_MS = 20_000;
/** Answers that do not prove that Helcim did nothing */
const UNCLEAR_STATUSES = [408, 409, 425, 429];
/** Helcim remembers an idempotency key for five minutes, so repeat at once */
const MAX_TRIES = 3;

/** The most Helcim lists at once */
export const TRANSACTIONS_PER_PAGE = 1000;

export type HelcimObject = Record<string, unknown>;

/** Card transaction, as returned by GET /card-transactions/{id} */
export interface HelcimTransaction {
  transactionId?: number | string;
  cardBatchId?: number | string;
  status?: string;
  type?: string;
  amount?: number | string;
  currency?: string;
  /** Two letters, such as "VI" */
  cardType?: string;
  /** Masked number */
  cardNumber?: string;
  invoiceNumber?: string;
  /** Mountain Time without a zone, such as "2026-12-30 14:05:09" */
  dateCreated?: string;
}

/** An answer from Helcim that is not a success */
export class HelcimError extends Error {
  readonly status: number;

  /**
   * @param status - HTTP status, or the one that says how to treat the answer
   * @param message - What Helcim said
   */
  constructor(status: number, message: string) {
    super(message);
    this.name = "HelcimError";
    this.status = status;
  }

  /** Whether Helcim certainly did not do what was asked */
  get isRefusal(): boolean {
    return (
      this.status >= 400 &&
      this.status < 500 &&
      !UNCLEAR_STATUSES.includes(this.status)
    );
  }
}

export interface HelcimClient {
  /** Open a HelcimPay.js session; returns the token for the payment window */
  createCheckout: (request: HelcimObject) => Promise<string>;
  getTransaction: (id: string) => Promise<HelcimTransaction>;
  /** One page of the transactions of some days, both included */
  listTransactions: (
    days: { from: string; to: string },
    page: number,
  ) => Promise<HelcimTransaction[]>;
  /** Whether the batch of a payment is closed. Decides reverse or refund. */
  isBatchClosed: (batchId: string) => Promise<boolean>;
  /** Give back part or all of a settled payment */
  refund: (
    transactionId: string,
    amount: number,
    details: RefundDetails,
  ) => Promise<HelcimTransaction>;
  /** Cancel a payment that is not settled yet; always the full amount */
  reverse: (
    transactionId: string,
    details: RefundDetails,
  ) => Promise<HelcimTransaction>;
}

export interface RefundDetails {
  /** UUID of our refund */
  idempotencyKey: string;
  ipAddress: string;
}

/**
 * Read what went wrong from an error answer
 * @param text - Response body
 * @returns Short text without markup
 */
function readErrorText(text: string): string {
  try {
    const { errors, message } = JSON.parse(text) as HelcimObject;
    const reason = errors ?? message;
    return (typeof reason === "string" ? reason : JSON.stringify(reason)).slice(
      0,
      200,
    );
  } catch {
    return "no details";
  }
}

/**
 * Create a client
 * @param apiToken - HELCIM_API_TOKEN
 * @param fetcher - fetch, replaceable in tests
 * @returns Client
 */
export function createHelcimClient(
  apiToken: string,
  fetcher: typeof fetch = fetch,
): HelcimClient {
  /** Send one request and read the JSON answer */
  async function send(
    method: "GET" | "POST",
    path: string,
    body?: HelcimObject,
    idempotencyKey?: string,
  ): Promise<HelcimObject> {
    const response = await fetcher(`${API}${path}`, {
      method,
      headers: {
        "api-token": apiToken,
        accept: "application/json",
        ...(body && { "Content-Type": "application/json" }),
        ...(idempotencyKey && { "idempotency-key": idempotencyKey }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new HelcimError(response.status, readErrorText(text));
    }
    return JSON.parse(text) as HelcimObject;
  }

  /** Send a payment request, and again while the outcome is unclear */
  async function sendPayment(
    path: string,
    body: HelcimObject,
    idempotencyKey: string,
    triesLeft = MAX_TRIES,
  ): Promise<HelcimTransaction> {
    try {
      return await send("POST", path, body, idempotencyKey);
    } catch (error) {
      if (error instanceof HelcimError && error.isRefusal) {
        // After an unclear answer, a refusal can mean "already done".
        throw triesLeft === MAX_TRIES
          ? error
          : new HelcimError(409, error.message);
      }
      if (triesLeft <= 1) throw error;
      return sendPayment(path, body, idempotencyKey, triesLeft - 1);
    }
  }

  return {
    /** Open a payment window session */
    async createCheckout(request) {
      const { checkoutToken } = await send(
        "POST",
        "/helcim-pay/initialize",
        request,
      );
      if (typeof checkoutToken !== "string" || !checkoutToken) {
        throw new Error("Helcim sent no checkout token");
      }
      return checkoutToken;
    },
    /** Read one transaction */
    getTransaction: (id) =>
      send("GET", `/card-transactions/${encodeURIComponent(id)}`),
    /** List transactions by day, in Mountain Time */
    async listTransactions({ from, to }, page) {
      const query = new URLSearchParams({
        dateFrom: from,
        dateTo: to,
        limit: String(TRANSACTIONS_PER_PAGE),
        page: String(page),
      });
      const answer: unknown = await send("GET", `/card-transactions?${query}`);
      if (!Array.isArray(answer)) {
        throw new Error("Helcim sent no list of transactions");
      }
      return answer;
    },
    /** Ask whether a batch is settled */
    async isBatchClosed(batchId) {
      const { closed } = await send(
        "GET",
        `/card-batches/${encodeURIComponent(batchId)}`,
      );
      if (typeof closed !== "boolean") {
        throw new Error(
          `Helcim did not say whether batch ${batchId} is closed`,
        );
      }
      return closed;
    },
    /** Refund a settled payment */
    refund: (transactionId, amount, { idempotencyKey, ipAddress }) =>
      sendPayment(
        "/payment/refund",
        { originalTransactionId: Number(transactionId), amount, ipAddress },
        idempotencyKey,
      ),
    /** Undo a payment that is not settled yet */
    reverse: (transactionId, { idempotencyKey, ipAddress }) =>
      sendPayment(
        "/payment/reverse",
        { cardTransactionId: Number(transactionId), ipAddress },
        idempotencyKey,
      ),
  };
}
