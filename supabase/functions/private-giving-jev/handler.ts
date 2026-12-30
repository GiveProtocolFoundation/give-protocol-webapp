/**
 * Zero-log, zero-storage relay handler for the optional Private Giving Records
 * TypeSafe / Jev redacted receipt helper.
 *
 * Security & privacy invariants:
 * - Off unless `enabled === true` and `typesafeApiKey` is configured.
 * - Requires a valid signed-in user bearer token.
 * - Rate-limits in memory using a random per-isolate HMAC-SHA256 key so raw
 *   user IDs are not even retained in memory and nothing is written to Postgres.
 * - Logs NOTHING (no `console.*` calls, no request/response bodies, no user
 *   metadata, no upstream error text).
 * - Pins `model: "jev-1.16.0"` (rejects `jev-latest` or any other model).
 * - Forwards ONLY `{ model, state: { receipt_text }, questions }` to TypeSafe
 *   with `Authorization` and `Content-Type` headers — no user ID, IP address,
 *   cookies, or metadata.
 * @module private-giving-jev/handler
 */

import {
  buildCorsHeaders,
  handleCorsPreflight,
  isOriginDisallowed,
} from "../_shared/cors.ts";

export const PINNED_JEV_MODEL = "jev-1.16.0" as const;
export const DEFAULT_TYPESAFE_URL = "https://api.typesafe.ai/v1/systemone";

const MAX_RECEIPT_CHARS = 12_000;
const MAX_QUESTIONS = 16;
const MAX_CHOICE_OPTIONS = 24;
const MAX_KEY_CHARS = 80;
const MAX_INSTRUCTION_CHARS = 600;
const MAX_CRITERIA_CHARS = 400;

const DEFAULT_USER_LIMIT = 10;
const DEFAULT_GLOBAL_LIMIT = 60;
const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_BUCKETS = 2048;

interface ValidatedNoulQuestion {
  type: "noul";
  instructions: string;
  criteria: Record<string, string>;
}

interface ValidatedChoiceQuestion {
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
}

type ValidatedQuestion = ValidatedNoulQuestion | ValidatedChoiceQuestion;

/** Ephemeral in-memory rate-limiter interface */
export interface EphemeralRateLimiter {
  hit: (userId: string, nowMs?: number) => Promise<number>;
}

/** Dependencies injected into `handlePrivateGivingJev` */
export interface RelayDependencies {
  enabled: boolean;
  typesafeApiKey: string | null;
  typesafeUrl?: string;
  verifyUser: (bearerToken: string) => Promise<string | null>;
  rateLimiter: EphemeralRateLimiter;
  fetchImpl?: typeof fetch;
  allowedOrigins?: readonly string[];
}

interface WindowBucket {
  windowStartMs: number;
  hits: number;
}

/**
 * Create an in-memory fixed-window rate limiter keyed by a random per-boot
 * HMAC-SHA256 digest of the user ID. Writes nothing to disk or database.
 * @param options - Optional per-user limit, global limit, and window length
 * @returns Ephemeral rate limiter returning `0` when allowed or wait seconds
 */
export function createEphemeralRateLimiter(options?: {
  userMax?: number;
  globalMax?: number;
  windowMs?: number;
}): EphemeralRateLimiter {
  const userMax = options?.userMax ?? DEFAULT_USER_LIMIT;
  const globalMax = options?.globalMax ?? DEFAULT_GLOBAL_LIMIT;
  const windowMs = options?.windowMs ?? DEFAULT_WINDOW_MS;
  const secretBytes = crypto.getRandomValues(new Uint8Array(32));
  let hmacKeyPromise: Promise<CryptoKey> | null = null;

  const userBuckets = new Map<string, WindowBucket>();
  let globalBucket: WindowBucket = { windowStartMs: 0, hits: 0 };

  const getHmacKey = (): Promise<CryptoKey> => {
    hmacKeyPromise ??= crypto.subtle.importKey(
      "raw",
      secretBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return hmacKeyPromise;
  };

  const hashUser = async (userId: string): Promise<string> => {
    const key = await getHmacKey();
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(userId),
    );
    return Array.from(new Uint8Array(signature))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  };

  return {
    async hit(userId: string, nowMs?: number): Promise<number> {
      const digest = await hashUser(userId);
      const effectiveNowMs = nowMs ?? Date.now();
      const currentWindow = Math.floor(effectiveNowMs / windowMs) * windowMs;
      const waitSeconds = Math.max(
        1,
        Math.ceil((currentWindow + windowMs - effectiveNowMs) / 1000),
      );

      for (const [key, bucket] of userBuckets) {
        if (bucket.windowStartMs < currentWindow) {
          userBuckets.delete(key);
        }
      }

      if (globalBucket.windowStartMs !== currentWindow) {
        globalBucket = { windowStartMs: currentWindow, hits: 0 };
      }
      if (globalBucket.hits >= globalMax) {
        return waitSeconds;
      }

      const existing = userBuckets.get(digest);
      if (existing && existing.windowStartMs === currentWindow) {
        if (existing.hits >= userMax) {
          return waitSeconds;
        }
        existing.hits += 1;
        globalBucket.hits += 1;
        return 0;
      }

      if (userBuckets.size >= MAX_TRACKED_BUCKETS) {
        const oldestKey = userBuckets.keys().next().value;
        if (oldestKey) userBuckets.delete(oldestKey);
      }
      userBuckets.set(digest, { windowStartMs: currentWindow, hits: 1 });
      globalBucket.hits += 1;
      return 0;
    },
  };
}

/**
 * Check whether a value is a plain non-array JSON object
 * @param value - Unknown value
 * @returns True for plain objects
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate a single Noul or Choice question definition
 * @param raw - Raw question entry
 * @returns Reconstructed clean question object, or null when invalid
 */
function validateQuestion(raw: unknown): ValidatedQuestion | null {
  if (!isPlainObject(raw)) return null;
  const keys = Object.keys(raw);
  if (
    keys.some(
      (key) => key !== "type" && key !== "instructions" && key !== "criteria",
    )
  ) {
    return null;
  }

  const questionType = raw.type;
  const instructions = raw.instructions;
  const rawCriteria = raw.criteria;

  if (
    (questionType !== "noul" && questionType !== "choice") ||
    typeof instructions !== "string" ||
    instructions.trim().length === 0 ||
    instructions.length > MAX_INSTRUCTION_CHARS ||
    !isPlainObject(rawCriteria)
  ) {
    return null;
  }

  const entries = Object.entries(rawCriteria);
  if (entries.length === 0 || entries.length > MAX_CHOICE_OPTIONS) {
    return null;
  }

  const cleanCriteria: Record<string, string> = {};
  for (const [optKey, optDesc] of entries) {
    if (
      optKey.length === 0 ||
      optKey.length > MAX_KEY_CHARS ||
      !/^[A-Za-z0-9_-]+$/.test(optKey) ||
      typeof optDesc !== "string" ||
      optDesc.trim().length === 0 ||
      optDesc.length > MAX_CRITERIA_CHARS
    ) {
      return null;
    }
    if (questionType === "noul" && optKey !== "true" && optKey !== "false") {
      return null;
    }
    cleanCriteria[optKey] = optDesc;
  }

  return {
    type: questionType,
    instructions,
    criteria: cleanCriteria,
  };
}

/**
 * Validate and reconstruct the incoming relay body, rejecting extra fields,
 * unpinned models, oversized receipts, or malformed questions.
 * @param body - Parsed JSON body
 * @returns Clean receipt text and questions, or null when invalid
 */
function validateRelayRequest(body: unknown): {
  receiptText: string;
  questions: Record<string, ValidatedQuestion>;
} | null {
  if (!isPlainObject(body)) return null;

  for (const topKey of Object.keys(body)) {
    if (topKey !== "model" && topKey !== "state" && topKey !== "questions") {
      return null;
    }
  }

  if (body.model !== undefined && body.model !== PINNED_JEV_MODEL) {
    return null;
  }

  if (!isPlainObject(body.state)) return null;
  const stateKeys = Object.keys(body.state);
  if (stateKeys.length !== 1 || stateKeys[0] !== "receipt_text") {
    return null;
  }
  const receiptText = body.state.receipt_text;
  if (
    typeof receiptText !== "string" ||
    receiptText.trim().length === 0 ||
    receiptText.length > MAX_RECEIPT_CHARS
  ) {
    return null;
  }

  if (!isPlainObject(body.questions)) return null;
  const questionEntries = Object.entries(body.questions);
  if (questionEntries.length === 0 || questionEntries.length > MAX_QUESTIONS) {
    return null;
  }

  const cleanQuestions: Record<string, ValidatedQuestion> = {};
  for (const [questionId, rawQuestion] of questionEntries) {
    if (
      questionId.length === 0 ||
      questionId.length > MAX_KEY_CHARS ||
      !/^[a-z0-9_]+$/.test(questionId)
    ) {
      return null;
    }
    const valid = validateQuestion(rawQuestion);
    if (!valid) return null;
    cleanQuestions[questionId] = valid;
  }

  return { receiptText, questions: cleanQuestions };
}

/**
 * Sanitize TypeSafe's `/v1/systemone` response down to verified `answers` only
 * @param raw - Upstream parsed JSON
 * @param expectedQuestions - Validated request questions
 * @returns Sanitized `{ answers }` object, or null when malformed
 */
function sanitizeUpstreamAnswers(
  raw: unknown,
  expectedQuestions: Record<string, ValidatedQuestion>,
): Record<string, unknown> | null {
  if (!isPlainObject(raw) || !isPlainObject(raw.answers)) return null;

  const sanitized: Record<string, unknown> = {};
  for (const [questionId, spec] of Object.entries(expectedQuestions)) {
    const entry = raw.answers[questionId];
    if (!isPlainObject(entry)) continue;

    if (
      spec.type === "noul" &&
      entry.type === "noul" &&
      typeof entry.noul === "number" &&
      Number.isFinite(entry.noul) &&
      entry.noul >= 0 &&
      entry.noul <= 1
    ) {
      sanitized[questionId] = { type: "noul", noul: entry.noul };
    } else if (
      spec.type === "choice" &&
      entry.type === "choice" &&
      typeof entry.choice === "string" &&
      Object.prototype.hasOwnProperty.call(spec.criteria, entry.choice) &&
      isPlainObject(entry.probabilities)
    ) {
      const cleanProbabilities: Record<string, number> = {};
      for (const optKey of Object.keys(spec.criteria)) {
        const prob = entry.probabilities[optKey];
        if (
          typeof prob === "number" &&
          Number.isFinite(prob) &&
          prob >= 0 &&
          prob <= 1
        ) {
          cleanProbabilities[optKey] = prob;
        }
      }
      sanitized[questionId] = {
        type: "choice",
        choice: entry.choice,
        probabilities: cleanProbabilities,
      };
    }
  }

  return sanitized;
}

/**
 * Build a non-cached JSON HTTP response with allowlisted CORS headers
 * @param req - Incoming request
 * @param status - HTTP status code
 * @param payload - Response object containing no sensitive content on error
 * @param allowedOrigins - Optional explicit origin allowlist
 * @param extraHeaders - Optional extra headers (such as `Retry-After`)
 * @returns HTTP Response
 */
function respondJson(
  req: Request,
  status: number,
  payload: Record<string, unknown>,
  allowedOrigins?: readonly string[],
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req, { allowlist: allowedOrigins }),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

/**
 * Extract Bearer token from Authorization header
 * @param req - Incoming request
 * @returns Token string, or null
 */
function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("Authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Handle an incoming request to `private-giving-jev`.
 * Stores and logs nothing.
 * @param req - Incoming HTTP request
 * @param deps - Relay configuration, auth verifier, and rate limiter
 * @returns HTTP Response
 */
export async function handlePrivateGivingJev(
  req: Request,
  deps: RelayDependencies,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return handleCorsPreflight(req, { allowlist: deps.allowedOrigins });
  }

  if (isOriginDisallowed(req, deps.allowedOrigins)) {
    return respondJson(
      req,
      403,
      { error: "Origin not allowed" },
      deps.allowedOrigins,
    );
  }

  if (req.method !== "POST") {
    return respondJson(
      req,
      405,
      { error: "Method not allowed" },
      deps.allowedOrigins,
    );
  }

  if (!deps.enabled || !deps.typesafeApiKey) {
    return respondJson(
      req,
      503,
      { error: "Receipt helper is unavailable" },
      deps.allowedOrigins,
    );
  }

  const bearer = extractBearerToken(req);
  if (!bearer) {
    return respondJson(
      req,
      401,
      { error: "Unauthorized" },
      deps.allowedOrigins,
    );
  }

  let userId: string | null = null;
  try {
    userId = await deps.verifyUser(bearer);
  } catch {
    userId = null;
  }
  if (!userId) {
    return respondJson(
      req,
      401,
      { error: "Unauthorized" },
      deps.allowedOrigins,
    );
  }

  const waitSeconds = await deps.rateLimiter.hit(userId);
  // Drop userId reference immediately; it is never forwarded or logged
  userId = null;
  if (waitSeconds > 0) {
    return respondJson(
      req,
      429,
      { error: "Too many requests" },
      deps.allowedOrigins,
      { "Retry-After": String(waitSeconds) },
    );
  }

  const rawBody: unknown = await req.json().catch(() => null);
  const validated = validateRelayRequest(rawBody);
  if (!validated) {
    return respondJson(
      req,
      400,
      { error: "Invalid request payload" },
      deps.allowedOrigins,
    );
  }

  const fetchFn = deps.fetchImpl ?? globalThis.fetch;
  let upstreamResponse: Response;
  try {
    // Clean outbound request: NO user id, NO client IP headers, NO metadata
    upstreamResponse = await fetchFn(deps.typesafeUrl ?? DEFAULT_TYPESAFE_URL, {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${deps.typesafeApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: PINNED_JEV_MODEL,
        state: {
          receipt_text: validated.receiptText,
        },
        questions: validated.questions,
      }),
    });
  } catch {
    return respondJson(
      req,
      502,
      { error: "Upstream service unavailable" },
      deps.allowedOrigins,
    );
  }

  if (!upstreamResponse.ok) {
    const status = upstreamResponse.status === 429 ? 429 : 502;
    return respondJson(
      req,
      status,
      {
        error:
          status === 429 ? "Too many requests" : "Upstream service unavailable",
      },
      deps.allowedOrigins,
    );
  }

  const upstreamJson: unknown = await upstreamResponse
    .json()
    .catch(() => null);
  const answers = sanitizeUpstreamAnswers(upstreamJson, validated.questions);
  if (!answers) {
    return respondJson(
      req,
      502,
      { error: "Upstream service unavailable" },
      deps.allowedOrigins,
    );
  }

  return respondJson(req, 200, { answers }, deps.allowedOrigins);
}
