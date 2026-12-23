import { describe, it, expect } from "@jest/globals";
import { handler } from "../../../../netlify/functions/csp-report.mjs";

describe("csp-report Netlify function", () => {
  it("returns a promise, because the runtime ignores plain return values", () => {
    const response = handler({ httpMethod: "POST", body: "{}" });
    expect(response).toBeInstanceOf(Promise);
  });

  it("acknowledges a report with 204", async () => {
    const body = JSON.stringify({
      "csp-report": {
        "document-uri": "https://example.com/",
        "violated-directive": "img-src",
      },
    });
    const response = await handler({ httpMethod: "POST", body });
    expect(response.statusCode).toBe(204);
  });

  it("rejects anything but POST", async () => {
    const response = await handler({ httpMethod: "GET", body: null });
    expect(response.statusCode).toBe(405);
  });
});
