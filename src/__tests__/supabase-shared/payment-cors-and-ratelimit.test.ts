// Regression tests for GIV-1065:
// Payment-path Edge Function origin-allowlist CORS helper, logging hygiene,
// and per-IP rate limiting.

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
import { extractClientIp } from "../../../supabase/functions/_shared/rate-limit.ts";

const FUNCTIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../supabase/functions",
);
const PAYMENT_FUNCTIONS = [
  "helcim-create-checkout",
  "helcim-confirm-payment",
  "checkout-handoff",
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
  /**
   * Read one source file of the edge functions
   * @param file - Path below supabase/functions
   * @returns Its text
   */
  const readSource = (file: string): string =>
    fs.readFileSync(path.join(FUNCTIONS_DIR, file), "utf8");

  describe.each(PAYMENT_FUNCTIONS)("%s", (fnName) => {
    const source =
      readSource(`${fnName}/index.ts`) + readSource(`${fnName}/handler.ts`);

    it("does not return wildcard Access-Control-Allow-Origin: *", () => {
      expect(source).not.toMatch(
        /Access-Control-Allow-Origin['"]?\s*:\s*['"]\*['"]/,
      );
    });

    it("answers through serveJson, which checks the origin", () => {
      expect(source).toContain("serveJson(req");
    });

    it("limits attempts per IP address", () => {
      expect(source).toContain("await limitAttempts(");
    });
  });

  it("serveJson uses the shared CORS helper", () => {
    const source = readSource("_shared/json-endpoint.ts");
    expect(source).toMatch(/from\s+["']\.\/cors\.ts["']/);
    expect(source).toContain("handleCorsPreflight(");
    expect(source).toContain("buildCorsHeaders(");
    expect(source).toContain("isOriginDisallowed(");
  });
});

describe("GIV-1065: extractClientIp", () => {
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
