// Regression tests for GIV-1065:
// Payment-path Edge Function origin-allowlist CORS helper, logging hygiene,
// and helcim-pay per-IP rate limiting.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "@jest/globals";
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  getAllowedOrigins,
  handleCorsPreflight,
  isOriginDisallowed,
  normalizeOrigin,
  parseAllowedOrigins,
  resolveAllowedOrigin,
} from "../../../supabase/functions/_shared/cors.ts";
import {
  SlidingWindowRateLimiter,
  extractClientIp,
} from "../../../supabase/functions/_shared/rate-limit.ts";

const FUNCTIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/functions",
);
const PAYMENT_FUNCTIONS = [
  "helcim-pay",
  "helcim-payment",
  "helcim-subscription",
  "helcim-validate",
] as const;

class SimpleHeaders {
  private readonly map = new Map<string, string>();
  constructor(init: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(init)) {
      this.map.set(k.toLowerCase(), v);
    }
  }
  get(name: string): string | null {
    return this.map.get(name.toLowerCase()) ?? null;
  }
}

beforeAll(() => {
  if (typeof globalThis.Response === "undefined") {
    (globalThis as unknown as { Response: unknown }).Response = class {
      readonly status: number;
      readonly headers: SimpleHeaders;
      readonly body: unknown;
      constructor(
        body: unknown,
        init?: { status?: number; headers?: Record<string, string> },
      ) {
        this.body = body;
        this.status = init?.status ?? 200;
        this.headers = new SimpleHeaders(init?.headers ?? {});
      }
    };
  }
});

function makeRequest(
  method: string,
  headers: Record<string, string> = {},
): Request {
  return {
    method,
    headers: new SimpleHeaders(headers),
  } as unknown as Request;
}

describe("GIV-1065: shared payment-path CORS allowlist helper", () => {
  describe("normalizeOrigin & parseAllowedOrigins", () => {
    it("normalizes valid http/https origins and strips trailing slashes", () => {
      expect(normalizeOrigin("https://giveprotocol.io/")).toBe(
        "https://giveprotocol.io",
      );
      expect(normalizeOrigin("  http://localhost:5173/  ")).toBe(
        "http://localhost:5173",
      );
    });

    it("rejects wildcards, invalid URLs, non-http schemes, paths, and credentials", () => {
      expect(normalizeOrigin("*")).toBeNull();
      expect(normalizeOrigin("")).toBeNull();
      expect(normalizeOrigin(null)).toBeNull();
      expect(normalizeOrigin("not-a-url")).toBeNull();
      expect(normalizeOrigin("ftp://giveprotocol.io")).toBeNull();
      expect(normalizeOrigin("data:text/html,hello")).toBeNull();
      expect(normalizeOrigin("https://giveprotocol.io/donate")).toBeNull();
      expect(normalizeOrigin("https://user:pass@giveprotocol.io")).toBeNull();
    });

    it("deduplicates and filters comma-separated allowlist entries", () => {
      expect(
        parseAllowedOrigins(
          "https://giveprotocol.io, *, https://giveprotocol.io/, https://staging.giveprotocol.io",
        ),
      ).toEqual(["https://giveprotocol.io", "https://staging.giveprotocol.io"]);
    });
  });

  describe("getAllowedOrigins", () => {
    it("uses ALLOWED_ORIGINS exclusively when configured", () => {
      expect(
        getAllowedOrigins({
          allowedOrigins: "https://giveprotocol.io,https://www.giveprotocol.io",
          publicAppUrl: "https://preview.giveprotocol.io",
        }),
      ).toEqual(["https://giveprotocol.io", "https://www.giveprotocol.io"]);
    });

    it("falls back to DEFAULT_ALLOWED_ORIGINS plus PUBLIC_APP_URL when ALLOWED_ORIGINS is unset", () => {
      const origins = getAllowedOrigins({
        allowedOrigins: "",
        publicAppUrl: "https://preview.giveprotocol.io",
      });
      expect(origins).toEqual([
        ...DEFAULT_ALLOWED_ORIGINS,
        "https://preview.giveprotocol.io",
      ]);
    });
  });

  describe("allowed vs disallowed origins", () => {
    const allowlist = [
      "https://giveprotocol.io",
      "https://staging.giveprotocol.io",
      "http://localhost:5173",
    ];

    it("returns a single matching ACAO header and Vary: Origin for allowed origins", () => {
      for (const origin of allowlist) {
        const req = makeRequest("POST", { Origin: origin });
        expect(resolveAllowedOrigin(origin, allowlist)).toBe(origin);
        expect(isOriginDisallowed(req, allowlist)).toBe(false);

        const headers = buildCorsHeaders(req, { allowlist });
        expect(headers["Access-Control-Allow-Origin"]).toBe(origin);
        expect(headers.Vary).toBe("Origin");
      }
    });

    it("omits ACAO header and marks disallowed origins (including lookalikes)", () => {
      const badOrigins = [
        "https://evil.example",
        "https://giveprotocol.io.evil.example",
        "https://evilgiveprotocol.io",
        "http://giveprotocol.io",
        "null",
      ];

      for (const origin of badOrigins) {
        const req = makeRequest("POST", { Origin: origin });
        expect(resolveAllowedOrigin(origin, allowlist)).toBeNull();
        expect(isOriginDisallowed(req, allowlist)).toBe(true);

        const headers = buildCorsHeaders(req, { allowlist });
        expect(headers["Access-Control-Allow-Origin"]).toBeUndefined();
        expect(headers.Vary).toBe("Origin");
      }
    });

    it("handles OPTIONS preflight: 204 for allowed origin, 403 without ACAO for disallowed origin", () => {
      const allowedRes = handleCorsPreflight(
        makeRequest("OPTIONS", { Origin: "https://giveprotocol.io" }),
        { allowlist },
      );
      expect(allowedRes.status).toBe(204);
      expect(allowedRes.headers.get("Access-Control-Allow-Origin")).toBe(
        "https://giveprotocol.io",
      );
      expect(allowedRes.headers.get("Vary")).toBe("Origin");

      const deniedRes = handleCorsPreflight(
        makeRequest("OPTIONS", { Origin: "https://evil.example" }),
        { allowlist },
      );
      expect(deniedRes.status).toBe(403);
      expect(deniedRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(deniedRes.headers.get("Vary")).toBe("Origin");
    });

    it("permits server-to-server requests with no Origin header without emitting ACAO", () => {
      const req = makeRequest("POST");
      expect(isOriginDisallowed(req, allowlist)).toBe(false);
      const headers = buildCorsHeaders(req, { allowlist });
      expect(headers["Access-Control-Allow-Origin"]).toBeUndefined();
    });
  });
});

describe("GIV-1065: payment-path Edge Functions contract & logging audit", () => {
  describe.each(PAYMENT_FUNCTIONS)("%s", (fnName) => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, fnName, "index.ts"),
      "utf8",
    );

    it("does not return wildcard Access-Control-Allow-Origin: *", () => {
      expect(source).not.toMatch(
        /Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/,
      );
    });

    it("uses the shared ../_shared/cors.ts helper for preflight and origin checks", () => {
      expect(source).toMatch(/from\s+["']\.\.\/_shared\/cors\.ts["']/);
      expect(source).toContain("handleCorsPreflight(");
      expect(source).toContain("buildCorsHeaders(");
      expect(source).toContain("isOriginDisallowed(");
    });

    it("does not log cardNumber, cardToken, or raw Helcim errorText", () => {
      const logStatements =
        source.match(/console\.(log|warn|error|info|debug)\([^)]*\)/g) ?? [];
      for (const stmt of logStatements) {
        expect(stmt).not.toMatch(/\b(cardNumber|cardToken|errorText)\b/);
      }
    });
  });

  it("enforces per-IP rate limiting on helcim-pay initialization", () => {
    const source = fs.readFileSync(
      path.join(FUNCTIONS_DIR, "helcim-pay", "index.ts"),
      "utf8",
    );
    expect(source).toMatch(/from\s+['"]\.\.\/_shared\/rate-limit\.ts['"]/);
    expect(source).toContain("SlidingWindowRateLimiter");
    expect(source).toContain("status: 429");
    expect(source).toContain("Retry-After");
  });
});

describe("GIV-1065: SlidingWindowRateLimiter & extractClientIp", () => {
  it("allows up to maxRequests in window, rejects overflow with Retry-After, and recovers after window", () => {
    const limiter = new SlidingWindowRateLimiter(3, 60_000);
    const t0 = 1_000_000;

    expect(limiter.check("203.0.113.1", t0)).toEqual({
      allowed: true,
      remaining: 2,
      retryAfterSeconds: 0,
    });
    expect(limiter.check("203.0.113.1", t0 + 1_000).allowed).toBe(true);
    expect(limiter.check("203.0.113.1", t0 + 2_000).remaining).toBe(0);

    const blocked = limiter.check("203.0.113.1", t0 + 3_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(57);

    // Independent IP is unaffected
    expect(limiter.check("203.0.113.2", t0 + 3_000).allowed).toBe(true);

    // Recovers after window elapses
    expect(limiter.check("203.0.113.1", t0 + 60_001).allowed).toBe(true);
  });

  it("extracts client IP prioritizing cf-connecting-ip, then x-forwarded-for, then x-real-ip", () => {
    expect(
      extractClientIp(
        makeRequest("POST", {
          "cf-connecting-ip": "198.51.100.1",
          "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        }),
      ),
    ).toBe("198.51.100.1");

    expect(
      extractClientIp(
        makeRequest("POST", { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
      ),
    ).toBe("203.0.113.9");

    expect(
      extractClientIp(makeRequest("POST", { "x-real-ip": "192.0.2.5" })),
    ).toBe("192.0.2.5");

    expect(extractClientIp(makeRequest("POST"))).toBe("unknown");
  });
});
