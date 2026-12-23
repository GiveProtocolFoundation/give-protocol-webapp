/**
 * Shared origin-allowlist CORS helper for payment-path Supabase Edge Functions.
 * @module _shared/cors
 * @description Enforces an explicit origin allowlist instead of wildcard `*`
 * (GIV-1065 / PCI DSS 6.2.4 / 6.4 / 12.8.5).
 *
 * Configuration:
 *   - Set `ALLOWED_ORIGINS` (comma-separated origins, e.g.
 *     "https://giveprotocol.io,https://www.giveprotocol.io") to explicitly
 *     control the allowlist in production or staging.
 *   - When `ALLOWED_ORIGINS` is unset/empty, falls back to
 *     `DEFAULT_ALLOWED_ORIGINS` (production + staging + localhost dev) plus
 *     `PUBLIC_APP_URL` if configured.
 *
 * Kept free of Deno-specific top-level imports so Jest unit tests can import
 * and exercise it directly.
 */

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "https://giveprotocol.io",
  "https://www.giveprotocol.io",
  "https://app.giveprotocol.io",
  "https://staging.giveprotocol.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

export const DEFAULT_ALLOWED_HEADERS =
  "authorization, x-client-info, apikey, content-type";

export const DEFAULT_ALLOWED_METHODS = "POST, OPTIONS";

export interface CorsEnv {
  allowedOrigins?: string | null;
  publicAppUrl?: string | null;
}

export interface CorsOptions {
  allowlist?: readonly string[];
  methods?: string;
  headers?: string;
}

/**
 * Normalizes a single origin string to canonical `scheme://host[:port]`.
 * Rejects wildcard `*`, invalid URLs, or strings with paths/queries/fragments.
 */
export function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "*") return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  // Reject origins carrying credentials, paths, query strings, or fragments
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  return parsed.origin;
}

/**
 * Parses a comma-separated list of origins into deduplicated canonical origins.
 */
export function parseAllowedOrigins(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const origins = raw
    .split(",")
    .map((entry) => normalizeOrigin(entry))
    .filter((origin): origin is string => origin !== null);
  return Array.from(new Set(origins));
}

/**
 * Reads CORS environment variables safely across Deno and Node/Jest runtimes.
 */
function readRuntimeCorsEnv(): CorsEnv {
  const denoGlobal = (
    globalThis as { Deno?: { env?: { get?: (k: string) => string | undefined } } }
  ).Deno;
  if (denoGlobal?.env?.get) {
    return {
      allowedOrigins: denoGlobal.env.get("ALLOWED_ORIGINS"),
      publicAppUrl: denoGlobal.env.get("PUBLIC_APP_URL"),
    };
  }
  return {};
}

/**
 * Resolves the active origin allowlist.
 * If `ALLOWED_ORIGINS` is set and yields at least one valid origin, that list
 * is used exclusively; otherwise falls back to `DEFAULT_ALLOWED_ORIGINS` plus
 * `PUBLIC_APP_URL` (if valid).
 */
export function getAllowedOrigins(env?: CorsEnv): string[] {
  const resolvedEnv = env ?? readRuntimeCorsEnv();
  const configured = parseAllowedOrigins(resolvedEnv.allowedOrigins);
  if (configured.length > 0) {
    return configured;
  }

  const fallback = [...DEFAULT_ALLOWED_ORIGINS];
  const publicOrigin = normalizeOrigin(resolvedEnv.publicAppUrl);
  if (publicOrigin && !fallback.includes(publicOrigin)) {
    fallback.push(publicOrigin);
  }
  return fallback;
}

/**
 * Returns the canonical origin if `originHeader` matches the allowlist,
 * otherwise `null`.
 */
export function resolveAllowedOrigin(
  originHeader: string | null | undefined,
  allowlist: readonly string[],
): string | null {
  const normalized = normalizeOrigin(originHeader);
  if (!normalized) return null;
  return allowlist.includes(normalized) ? normalized : null;
}

/**
 * Returns true when the request carries an `Origin` header that is NOT in the
 * allowlist. Requests without an `Origin` header (e.g. server-to-server calls)
 * return false.
 */
export function isOriginDisallowed(
  req: Request,
  allowlist: readonly string[] = getAllowedOrigins(),
): boolean {
  const originHeader = req.headers.get("origin");
  if (!originHeader) return false;
  return resolveAllowedOrigin(originHeader, allowlist) === null;
}

/**
 * Builds CORS response headers for a given request.
 * Only sets `Access-Control-Allow-Origin` when the request's `Origin` header
 * matches a single entry in the allowlist; never returns `*`.
 */
export function buildCorsHeaders(
  req: Request,
  options: CorsOptions = {},
): Record<string, string> {
  const allowlist = options.allowlist ?? getAllowedOrigins();
  const allowedOrigin = resolveAllowedOrigin(
    req.headers.get("origin"),
    allowlist,
  );

  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": options.headers ?? DEFAULT_ALLOWED_HEADERS,
    "Access-Control-Allow-Methods": options.methods ?? DEFAULT_ALLOWED_METHODS,
    Vary: "Origin",
  };

  if (allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
  }

  return headers;
}

/**
 * Handles CORS `OPTIONS` preflight requests.
 * - Disallowed `Origin` → 403 Forbidden with no `Access-Control-Allow-Origin`.
 * - Allowed `Origin` → 204 No Content with single allowlisted origin header.
 * - Missing `Origin` → 204 No Content with `Vary: Origin` and no ACAO header.
 */
export function handleCorsPreflight(
  req: Request,
  options: CorsOptions = {},
): Response {
  const allowlist = options.allowlist ?? getAllowedOrigins();
  if (isOriginDisallowed(req, allowlist)) {
    return new Response(
      JSON.stringify({ success: false, error: "Origin not allowed" }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
          Vary: "Origin",
        },
      },
    );
  }

  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(req, { ...options, allowlist }),
  });
}
