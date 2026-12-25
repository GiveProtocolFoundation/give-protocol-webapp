/**
 * PayPal REST client: one token cache, one place for timeouts and errors.
 * @module _shared/paypal-client
 */

/** Any PayPal response body */
export type PayPalObject = Record<string, unknown>;

/** Refusals that mean the money had already moved */
const ALREADY_DONE_ISSUES = [
  "ORDER_ALREADY_CAPTURED",
  "DUPLICATE_INVOICE_ID",
  "CAPTURE_FULLY_REFUNDED",
];

/** Headers PayPal signs a webhook with */
export interface WebhookSignature {
  auth_algo: string;
  cert_url: string;
  transmission_id: string;
  transmission_sig: string;
  transmission_time: string;
}

/** A PayPal request that did not succeed */
export class PayPalError extends Error {
  /** HTTP status, or null when no answer arrived */
  readonly status: number | null;
  /** PayPal issue code such as INSTRUMENT_DECLINED */
  readonly issue: string | null;

  constructor(message: string, status: number | null, issue: string | null) {
    super(message);
    this.status = status;
    this.issue = issue;
  }

  /** True only when PayPal refused a capture or a refund, so no money moved */
  get isRefusal(): boolean {
    return (
      this.status === 422 && !ALREADY_DONE_ISSUES.includes(this.issue ?? "")
    );
  }
}

export interface PayPalClient {
  createOrder(order: PayPalObject, requestId: string): Promise<PayPalObject>;
  getOrder(orderId: string): Promise<PayPalObject>;
  /** paymentSource names a saved payment method; leave it out for a checkout */
  captureOrder(
    orderId: string,
    requestId: string,
    paymentSource?: PayPalObject,
  ): Promise<PayPalObject>;
  getCapture(captureId: string): Promise<PayPalObject>;
  refundCapture(
    captureId: string,
    requestId: string,
    refund: PayPalObject,
  ): Promise<PayPalObject>;
  getRefund(refundId: string): Promise<PayPalObject>;
  /** Whether PayPal still has a saved payment method */
  hasPaymentToken(tokenId: string): Promise<boolean>;
  /** Delete a saved payment method; also succeeds when it is already gone */
  deletePaymentToken(tokenId: string): Promise<void>;
  getDispute(disputeId: string): Promise<PayPalObject>;
  /** Ids of the disputes about a payment */
  listDisputeIds(captureId: string): Promise<string[]>;
  /** Whether PayPal sent a webhook; rawEvent must be valid JSON text */
  isWebhookGenuine(
    signature: WebhookSignature,
    webhookId: string,
    rawEvent: string,
  ): Promise<boolean>;
}

export interface PayPalConfig {
  clientId: string;
  clientSecret: string;
  /** "live", or anything else for the PayPal sandbox */
  mode: string | undefined;
}

const TIMEOUT_MS = 25_000;
/** Renew the access token this long before PayPal expires it */
const TOKEN_MARGIN_MS = 60_000;

/**
 * Read the first issue code from a PayPal error body
 * @param body - Response text
 * @returns Issue code, or null
 */
function readIssue(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as {
      name?: string;
      details?: Array<{ issue?: string }>;
    };
    return parsed.details?.[0]?.issue ?? parsed.name ?? null;
  } catch {
    return null;
  }
}

/**
 * Create a PayPal client. Keep one per function instance so that the access
 * token is reused.
 * @param config - Credentials and mode
 * @param fetcher - HTTP client, replaced in tests
 * @returns PayPal client
 */
export function createPayPalClient(
  config: PayPalConfig,
  fetcher: typeof fetch = fetch,
): PayPalClient {
  const baseUrl =
    config.mode === "live"
      ? "https://api-m.paypal.com"
      : "https://api-m.sandbox.paypal.com";
  let cachedToken: { value: string; expiresAt: number } | null = null;

  /**
   * Send one request and parse the JSON answer
   * @param path - API path
   * @param init - Fetch options
   * @returns Parsed body
   */
  async function send(path: string, init: RequestInit): Promise<PayPalObject> {
    let status: number | null = null;
    let body: string;
    try {
      const response = await fetcher(`${baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      body = await response.text();
      // A deletion answers with an empty body.
      if (response.ok) return JSON.parse(body || "{}") as PayPalObject;
    } catch (error) {
      // No complete answer: the request may still have taken effect.
      throw new PayPalError(`PayPal ${path}: ${String(error)}`, null, null);
    }
    throw new PayPalError(
      `PayPal ${path} answered ${status}`,
      status,
      readIssue(body),
    );
  }

  /**
   * Get an access token, from the cache while it is valid
   * @returns Access token
   */
  async function getToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now()) {
      return cachedToken.value;
    }
    const credentials = btoa(`${config.clientId}:${config.clientSecret}`);
    const answer = await send("/v1/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    cachedToken = {
      value: String(answer.access_token),
      expiresAt:
        Date.now() + Number(answer.expires_in ?? 0) * 1000 - TOKEN_MARGIN_MS,
    };
    return cachedToken.value;
  }

  /**
   * Send an authorized request
   * @param method - HTTP method
   * @param path - API path
   * @param requestId - PayPal-Request-Id: a repeat with the same id has no
   * second effect
   * @param body - JSON body, or JSON text to send unchanged
   * @returns Parsed answer
   */
  async function call(
    method: string,
    path: string,
    requestId: string | null = null,
    body: PayPalObject | string | null = null,
  ): Promise<PayPalObject> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${await getToken()}`,
      "Content-Type": "application/json",
      // The default answer may leave out the settlement breakdown.
      Prefer: "return=representation",
    };
    if (requestId) headers["PayPal-Request-Id"] = requestId;
    return send(path, {
      method,
      headers,
      ...(body
        ? { body: typeof body === "string" ? body : JSON.stringify(body) }
        : {}),
    });
  }

  /**
   * List the disputes about a payment
   * @param captureId - PayPal capture id
   * @returns Dispute ids
   */
  async function listDisputeIds(captureId: string): Promise<string[]> {
    const answer = await call(
      "GET",
      `/v1/customer/disputes?disputed_transaction_id=${encodeURIComponent(captureId)}`,
    );
    const items = (answer.items ?? []) as Array<{ dispute_id?: string }>;
    return items.flatMap((item) => item.dispute_id ?? []);
  }

  /**
   * Send a request about a saved payment method
   * @param method - HTTP method
   * @param tokenId - PayPal payment token id
   * @returns False when PayPal does not have it
   */
  async function callToken(method: string, tokenId: string): Promise<boolean> {
    try {
      await call(
        method,
        `/v3/vault/payment-tokens/${encodeURIComponent(tokenId)}`,
      );
      return true;
    } catch (error) {
      if (error instanceof PayPalError && error.status === 404) return false;
      throw error;
    }
  }

  /**
   * Delete a saved payment method
   * @param tokenId - PayPal payment token id
   */
  async function deletePaymentToken(tokenId: string): Promise<void> {
    await callToken("DELETE", tokenId);
  }

  /**
   * Ask PayPal whether it sent a webhook
   * @param signature - Signature headers of the delivery
   * @param webhookId - Id of our webhook at PayPal
   * @param rawEvent - Body exactly as received. It is placed in the request
   * unchanged, because parsing and writing it again can break the signature.
   * @returns True when PayPal confirms the signature
   */
  async function isWebhookGenuine(
    signature: WebhookSignature,
    webhookId: string,
    rawEvent: string,
  ): Promise<boolean> {
    const fields = JSON.stringify({ ...signature, webhook_id: webhookId });
    const answer = await call(
      "POST",
      "/v1/notifications/verify-webhook-signature",
      null,
      `${fields.slice(0, -1)},"webhook_event":${rawEvent}}`,
    );
    return answer.verification_status === "SUCCESS";
  }

  return {
    createOrder: (order, requestId) =>
      call("POST", "/v2/checkout/orders", requestId, order),
    getOrder: (orderId) =>
      call("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`),
    captureOrder: (orderId, requestId, paymentSource) =>
      call(
        "POST",
        `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
        requestId,
        paymentSource ? { payment_source: paymentSource } : null,
      ),
    getCapture: (captureId) =>
      call("GET", `/v2/payments/captures/${encodeURIComponent(captureId)}`),
    refundCapture: (captureId, requestId, refund) =>
      call(
        "POST",
        `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
        requestId,
        refund,
      ),
    getRefund: (refundId) =>
      call("GET", `/v2/payments/refunds/${encodeURIComponent(refundId)}`),
    getDispute: (disputeId) =>
      call("GET", `/v1/customer/disputes/${encodeURIComponent(disputeId)}`),
    listDisputeIds,
    hasPaymentToken: (tokenId) => callToken("GET", tokenId),
    deletePaymentToken,
    isWebhookGenuine,
  };
}
