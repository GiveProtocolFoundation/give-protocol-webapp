/**
 * Looks a charity up on a published national charity registry (IRS for US,
 * CRA for Canada, Charity Commission for England and Wales, SAT for Mexico).
 *
 * The request carries only the country and the tax ID or name being looked up,
 * in the request body, and never the donor's sign-in token, so the lookup is
 * not tied to the account. The result is a dated fact about the published list,
 * nothing more: it does not mean a gift is deductible, and some organizations
 * (such as churches in the US) can be exempt without being listed.
 * @module lib/privateGiving/charityLookup
 */

import { ENV } from "@/config/env";
import { IS_PRIVATE_GIVING_DEV_PREVIEW } from "./constants";
import { PrivateGivingError } from "./errors";

/** Metadata for a country's published charity registry */
export interface PublishedRegistryInfo {
  /** Short display name, e.g. "IRS", "CRA", "Charity Commission", "SAT" */
  registryName: string;
}

/**
 * Countries with a published charity registry lookup supported by the app.
 * Adding a new country registry requires only adding it here and in the
 * `lookup_charity_registry` database function.
 */
export const PUBLISHED_CHARITY_REGISTRIES: Readonly<
  Record<string, PublishedRegistryInfo>
> = {
  US: { registryName: "IRS" },
  CA: { registryName: "CRA" },
  GB: { registryName: "Charity Commission" },
  MX: { registryName: "SAT" },
};

/**
 * Get the published registry configured for a country code, if any
 * @param countryCode - ISO 3166-1 alpha-2 country code
 * @returns Registry metadata, or null when no published list is configured
 */
export function getPublishedRegistry(
  countryCode: string | null | undefined,
): PublishedRegistryInfo | null {
  if (!countryCode) return null;
  return PUBLISHED_CHARITY_REGISTRIES[countryCode.toUpperCase()] ?? null;
}

/** One organization on a published registry list */
export interface RegistryMatch {
  tax_id: string;
  name: string;
  city: string | null;
  state: string | null;
  listed_as_of: string | null;
}

/** Answer of a published registry lookup */
export interface CharityLookupResult {
  found: boolean;
  registry_available: boolean;
  registry_name: string | null;
  country: string;
  /** Date of the newest list that was loaded */
  list_date: string | null;
  matches: RegistryMatch[];
  /** True only in dev preview when using built-in sample data (no real Supabase key) */
  is_dev_sample?: boolean;
}

/** Small built-in sample dataset used strictly in dev preview without a real Supabase key */
const DEV_SAMPLE_ORGANIZATIONS: ReadonlyArray<{
  country: string;
  registry_name: string;
  tax_id: string;
  name: string;
  city: string;
  state: string;
  listed_as_of: string;
}> = [
  {
    country: "US",
    registry_name: "IRS",
    tax_id: "530196605",
    name: "AMERICAN NATIONAL RED CROSS",
    city: "WASHINGTON",
    state: "DC",
    listed_as_of: "2026-12-01",
  },
  {
    country: "US",
    registry_name: "IRS",
    tax_id: "123456789",
    name: "HOPE KITCHEN",
    city: "SPRINGFIELD",
    state: "IL",
    listed_as_of: "2026-12-01",
  },
  {
    country: "CA",
    registry_name: "CRA",
    tax_id: "119219814RR0001",
    name: "CANADIAN RED CROSS SOCIETY",
    city: "OTTAWA",
    state: "ON",
    listed_as_of: "2026-11-15",
  },
  {
    country: "GB",
    registry_name: "Charity Commission",
    tax_id: "202918",
    name: "OXFAM",
    city: "OXFORD",
    state: "OXF",
    listed_as_of: "2026-11-15",
  },
  {
    country: "MX",
    registry_name: "SAT",
    tax_id: "CRM6702109K6",
    name: "CRUZ ROJA MEXICANA IAP",
    city: "CIUDAD DE MEXICO",
    state: "CMX",
    listed_as_of: "2026-11-15",
  },
];

/**
 * Normalize a tax ID for comparison (uppercase, no spaces or hyphens)
 * @param taxId - Raw tax ID input
 * @returns Normalized string
 */
function normalizeTaxId(taxId: string | null | undefined): string {
  return (taxId ?? "").toUpperCase().replace(/[\s-]+/g, "");
}

/**
 * Whether the configured Supabase public key is missing or still a placeholder
 * @param key - Public Supabase key from ENV
 * @returns True when live requests cannot authenticate against Supabase
 */
function isPlaceholderKey(key: string | undefined): boolean {
  if (!key) return true;
  return (
    key.includes("your-key-here") ||
    key === "your-anon-key" ||
    key === "misconfigured"
  );
}

/**
 * Dev-preview lookup against the small built-in sample dataset
 */
function lookupDevSample(
  country: string,
  taxId: string,
  name: string,
): CharityLookupResult {
  const registry = getPublishedRegistry(country);
  if (!registry) {
    return {
      found: false,
      registry_available: false,
      registry_name: null,
      country,
      list_date: null,
      matches: [],
      is_dev_sample: true,
    };
  }
  const needleName = name.toLowerCase();
  const candidates = DEV_SAMPLE_ORGANIZATIONS.filter(
    (entry) => entry.country === country,
  );
  const matched =
    taxId.length >= 2
      ? candidates.filter((entry) => normalizeTaxId(entry.tax_id) === taxId)
      : candidates.filter((entry) =>
          entry.name.toLowerCase().includes(needleName),
        );
  const matches: RegistryMatch[] = matched.slice(0, 5).map((entry) => ({
    tax_id: entry.tax_id,
    name: entry.name,
    city: entry.city,
    state: entry.state,
    listed_as_of: entry.listed_as_of,
  }));
  return {
    found: matches.length > 0,
    registry_available: true,
    registry_name: registry.registryName,
    country,
    list_date: matches[0]?.listed_as_of ?? candidates[0]?.listed_as_of ?? null,
    matches,
    is_dev_sample: true,
  };
}

/**
 * Dev-preview fallback when a real key is configured but lookup_charity_registry
 * has not been migrated yet: queries the existing search_charity_organizations RPC.
 */
async function lookupSearchRpcDevPreview(
  country: string,
  taxId: string,
  name: string,
  fetchFn: typeof fetch,
): Promise<CharityLookupResult> {
  const registry = getPublishedRegistry(country);
  let response: Response;
  try {
    response = await fetchFn(
      `${ENV.SUPABASE_URL}/rest/v1/rpc/search_charity_organizations`,
      {
        method: "POST",
        headers: {
          apikey: ENV.SUPABASE_ANON_KEY ?? "",
          "Content-Type": "application/json",
        },
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        body: JSON.stringify({
          search_query: taxId || name,
          filter_country: country,
          result_limit: 5,
          result_offset: 0,
        }),
      },
    );
  } catch {
    throw new PrivateGivingError("lookup_failed");
  }
  if (!response.ok) throw new PrivateGivingError("lookup_failed");
  let rows: Array<{
    ein: string;
    name: string;
    city: string | null;
    state: string | null;
    registry_source?: string | null;
    data_vintage?: string | null;
    last_synced_at?: string | null;
  }>;
  try {
    rows = await response.json();
  } catch {
    throw new PrivateGivingError("lookup_failed");
  }
  if (!Array.isArray(rows)) throw new PrivateGivingError("lookup_failed");
  const matches: RegistryMatch[] = rows.slice(0, 5).map((row) => ({
    tax_id: row.ein,
    name: row.name,
    city: row.city ?? null,
    state: row.state ?? null,
    listed_as_of:
      typeof row.data_vintage === "string"
        ? row.data_vintage.slice(0, 10)
        : typeof row.last_synced_at === "string"
          ? row.last_synced_at.slice(0, 10)
          : null,
  }));
  return {
    found: matches.length > 0,
    registry_available: Boolean(registry) || matches.length > 0,
    registry_name: registry?.registryName ?? rows[0]?.registry_source ?? null,
    country,
    list_date: matches[0]?.listed_as_of ?? null,
    matches,
  };
}

/**
 * Look up an organization on its country's published charity registry
 * @param query - ISO alpha-2 country code, plus a tax ID number or organization name
 * @param fetchImpl - fetch implementation, replaced in tests
 * @returns Dated factual lookup result
 * @throws PrivateGivingError lookup_failed
 */
export async function lookupCharityRegistry(
  query: {
    country: string;
    taxId?: string | null;
    name?: string | null;
  },
  fetchImpl?: typeof fetch,
): Promise<CharityLookupResult> {
  const country = query.country.trim().toUpperCase();
  const taxId = normalizeTaxId(query.taxId);
  const name = query.name?.trim() ?? "";

  if (!/^[A-Z]{2}$/.test(country)) {
    throw new PrivateGivingError("lookup_failed");
  }
  const hasTaxId = country === "US" ? /^\d{9}$/.test(taxId) : taxId.length >= 2;
  const hasName = name.length >= 3;
  if (!hasTaxId && !hasName) {
    throw new PrivateGivingError("lookup_failed");
  }

  if (
    IS_PRIVATE_GIVING_DEV_PREVIEW &&
    isPlaceholderKey(ENV.SUPABASE_ANON_KEY)
  ) {
    return lookupDevSample(country, hasTaxId ? taxId : "", name);
  }

  if (!ENV.SUPABASE_URL || !ENV.SUPABASE_ANON_KEY) {
    throw new PrivateGivingError("lookup_failed");
  }

  const body = hasTaxId
    ? { p_country: country, p_tax_id: taxId }
    : { p_country: country, p_name: name.slice(0, 200) };

  let response: Response;
  try {
    response = await (fetchImpl ?? globalThis.fetch)(
      `${ENV.SUPABASE_URL}/rest/v1/rpc/lookup_charity_registry`,
      {
        method: "POST",
        // Only the public key: no session, no cookies
        headers: {
          apikey: ENV.SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        body: JSON.stringify(body),
      },
    );
  } catch {
    throw new PrivateGivingError("lookup_failed");
  }
  if (response.status === 404 && IS_PRIVATE_GIVING_DEV_PREVIEW) {
    return lookupSearchRpcDevPreview(
      country,
      hasTaxId ? taxId : "",
      name,
      fetchImpl ?? globalThis.fetch,
    );
  }
  if (!response.ok) throw new PrivateGivingError("lookup_failed");

  let data: Partial<CharityLookupResult>;
  try {
    data = (await response.json()) as Partial<CharityLookupResult>;
  } catch {
    throw new PrivateGivingError("lookup_failed");
  }

  const registry = getPublishedRegistry(country);
  return {
    found: Boolean(data.found),
    registry_available:
      typeof data.registry_available === "boolean"
        ? data.registry_available
        : Boolean(registry),
    registry_name:
      typeof data.registry_name === "string"
        ? data.registry_name
        : (registry?.registryName ?? null),
    country,
    list_date: typeof data.list_date === "string" ? data.list_date : null,
    matches: Array.isArray(data.matches) ? data.matches.slice(0, 5) : [],
  };
}
