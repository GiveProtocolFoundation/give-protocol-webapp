/**
 * Common shell of the browser-facing payment functions: origin allowlist,
 * POST only, JSON in and out, and errors that never leak internals.
 * @module _shared/json-endpoint
 */

import {
  buildCorsHeaders,
  handleCorsPreflight,
  isOriginDisallowed,
} from "./cors.ts";

/** An error whose message may be shown to the caller */
export class HttpError extends Error {
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    message: string,
    headers: Record<string, string> = {},
  ) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export type JsonBody = Record<string, unknown>;

/**
 * Read a JSON object from a request
 * @param req - Incoming request
 * @returns The parsed object
 * @throws HttpError when the body is not a JSON object
 */
async function readJsonObject(req: Request): Promise<JsonBody> {
  const body: unknown = await req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "Invalid JSON body");
  }
  return body as JsonBody;
}

/**
 * Run a handler behind the shared checks
 * @param req - Incoming request
 * @param handler - Returns the response body for a valid request
 * @returns HTTP response
 */
export async function serveJson(
  req: Request,
  handler: (body: JsonBody, req: Request) => Promise<JsonBody>,
): Promise<Response> {
  if (req.method === "OPTIONS") return handleCorsPreflight(req);

  const headers = {
    ...buildCorsHeaders(req),
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  try {
    if (isOriginDisallowed(req)) throw new HttpError(403, "Origin not allowed");
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed");
    const result = await handler(await readJsonObject(req), req);
    return new Response(JSON.stringify({ success: true, ...result }), {
      status: 200,
      headers,
    });
  } catch (error) {
    const known = error instanceof HttpError ? error : null;
    if (!known) console.error("Unexpected error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: known?.message ?? "Something went wrong. Please try again.",
      }),
      {
        status: known?.status ?? 500,
        headers: { ...headers, ...known?.headers },
      },
    );
  }
}
