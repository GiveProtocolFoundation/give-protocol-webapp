/**
 * PayPal REST client: one token cache, one place for timeouts and errors.
 * @module _shared/paypal-client
 */

/** Any PayPal response body */
export type PayPalObject = Record<string, unknown>;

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

  /** True only when PayPal refused a capture, so the donor was not charged */
  get isRefusal(): boolean {
    return this.status === 422 && this.issue !== "ORDER_ALREADY_CAPTURED";
  }
}

export interface PayPalClient {
  createOrder(order: PayPalObject, requestId: string): Promise<PayPalObject>;
  getOrder(orderId: string): Promise<PayPalObject>;
  captureOrder(orderId: string, requestId: string): Promise<PayPalObject>;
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
      if (response.ok) return JSON.parse(body) as PayPalObject;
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
   * @param body - JSON body
   * @returns Parsed answer
   */
  async function call(
    method: string,
    path: string,
    requestId?: string,
    body?: PayPalObject,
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
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  return {
    createOrder: (order, requestId) =>
      call("POST", "/v2/checkout/orders", requestId, order),
    getOrder: (orderId) =>
      call("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`),
    captureOrder: (orderId, requestId) =>
      call(
        "POST",
        `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
        requestId,
      ),
  };
}
