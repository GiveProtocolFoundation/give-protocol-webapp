/**
 * @jest-environment node
 */
import { describe, it, expect, jest } from "@jest/globals";
import { getPublishedRegistry, lookupCharityRegistry } from "../charityLookup";

interface Init {
  method?: string;
  credentials?: string;
  body?: unknown;
  headers?: unknown;
}

describe("published charity registry lookup", () => {
  it("knows supported published registries by country code", () => {
    expect(getPublishedRegistry("US")).toEqual({ registryName: "IRS" });
    expect(getPublishedRegistry("ca")).toEqual({ registryName: "CRA" });
    expect(getPublishedRegistry("GB")).toEqual({
      registryName: "Charity Commission",
    });
    expect(getPublishedRegistry("MX")).toEqual({ registryName: "SAT" });
    expect(getPublishedRegistry("DE")).toBeNull();
  });

  it("sends only the country and tax ID, in the body, without sign-in token or cookies", async () => {
    const fetchMock = jest.fn((_url: string, _init: Init) =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            found: true,
            registry_available: true,
            registry_name: "IRS",
            country: "US",
            list_date: "2026-12-20",
            matches: [
              {
                tax_id: "123456789",
                name: "HOPE KITCHEN",
                city: "SPRINGFIELD",
                state: "IL",
                listed_as_of: "2026-12-20",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    const result = await lookupCharityRegistry(
      { country: "us", taxId: "12-3456789", name: "ignored" },
      fetchMock as unknown as typeof fetch,
    );
    expect(result.found).toBe(true);
    expect(result.registry_name).toBe("IRS");
    expect(result.matches[0].tax_id).toBe("123456789");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://mock-supabase-url.supabase.co/rest/v1/rpc/lookup_charity_registry",
    );
    expect(url).not.toContain("123456789");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(init.body as string)).toEqual({
      p_country: "US",
      p_tax_id: "123456789",
    });
    const headers = init.headers as Record<string, string>;
    expect(Object.keys(headers).map((h) => h.toLowerCase())).not.toContain(
      "authorization",
    );
  });

  it("looks up a non-US organization by name or alphanumeric tax ID", async () => {
    const fetchMock = jest.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            found: true,
            registry_available: true,
            registry_name: "CRA",
            country: "CA",
            list_date: "2026-11-15",
            matches: [
              {
                tax_id: "119219814RR0001",
                name: "CANADIAN RED CROSS SOCIETY",
                city: "OTTAWA",
                state: "ON",
                listed_as_of: "2026-11-15",
              },
            ],
          }),
        ),
      ),
    );
    const byId = await lookupCharityRegistry(
      { country: "CA", taxId: "119219814 RR 0001" },
      fetchMock as unknown as typeof fetch,
    );
    expect(byId.registry_name).toBe("CRA");
    expect(
      JSON.parse(
        (fetchMock.mock.calls[0] as unknown as [string, Init])[1]
          .body as string,
      ),
    ).toEqual({
      p_country: "CA",
      p_tax_id: "119219814RR0001",
    });

    await lookupCharityRegistry(
      { country: "GB", name: "  Oxfam " },
      fetchMock as unknown as typeof fetch,
    );
    expect(
      JSON.parse(
        (fetchMock.mock.calls[1] as unknown as [string, Init])[1]
          .body as string,
      ),
    ).toEqual({
      p_country: "GB",
      p_name: "Oxfam",
    });
  });

  it("reports failures and invalid inputs with a code only", async () => {
    const fetchMock = jest.fn(() =>
      Promise.resolve(new Response("boom", { status: 500 })),
    );
    await expect(
      lookupCharityRegistry(
        { country: "US", taxId: "123456789" },
        fetchMock as unknown as typeof fetch,
      ),
    ).rejects.toThrow("private_giving:lookup_failed");
    await expect(
      lookupCharityRegistry({ country: "", name: "Red Cross" }),
    ).rejects.toThrow("private_giving:lookup_failed");
    await expect(
      lookupCharityRegistry({ country: "US", name: "ab" }),
    ).rejects.toThrow("private_giving:lookup_failed");
  });
});
