import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  screenCharity,
  getCharitySanctionsScreen,
} from "./ofacScreeningService";

interface InvokeArgs {
  body: Record<string, unknown>;
}
type InvokeFn = (
  _name: string,
  _args?: InvokeArgs,
) => Promise<{ data: unknown; error: unknown }>;

interface MockSupabase {
  from: ReturnType<typeof jest.fn>;
  functions: { invoke: ReturnType<typeof jest.fn> };
}

const sb = supabase as unknown as MockSupabase;
sb.functions = { invoke: jest.fn() };

const invokeMock = sb.functions.invoke as unknown as InvokeFn & {
  mockResolvedValue: (_v: { data: unknown; error: unknown }) => void;
  mockReset: () => void;
};

describe("ofacScreeningService", () => {
  beforeEach(() => {
    (invokeMock as unknown as { mockReset: () => void }).mockReset();
  });

  it("returns ok with passed result", async () => {
    invokeMock.mockResolvedValue({
      data: {
        success: true,
        status: "passed",
        flagged: false,
        result: null,
        snapshotAt: "2026-10-25T00:00:00Z",
      },
      error: null,
    });

    const result = await screenCharity({
      charityProfileId: "cp-1",
      orgName: "American Red Cross",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        status: "passed",
        flagged: false,
        result: null,
        snapshotAt: "2026-10-25T00:00:00Z",
      },
    });
  });

  it("flags matched officers", async () => {
    invokeMock.mockResolvedValue({
      data: {
        success: true,
        status: "flagged",
        flagged: true,
        result: {
          orgName: { queried: "Clean Org", matched: false },
          officers: [
            {
              queried: "Behzad Mesri",
              matched: true,
              matchedName: "MESRI, Behzad",
              matchedEntityNumber: "24003",
              matchedPrograms: ["CYBER2"],
            },
          ],
          wallets: [],
          flagged: true,
        },
        snapshotAt: "2026-10-25T00:00:00Z",
      },
      error: null,
    });

    const result = await screenCharity({
      charityProfileId: "cp-1",
      orgName: "Clean Org",
      officers: ["Behzad Mesri"],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected screening to succeed");
    }
    expect(result.data.status).toBe("flagged");
    expect(result.data.result?.officers[0].matchedName).toBe("MESRI, Behzad");
  });

  it("returns ok false when the function reports an error", async () => {
    invokeMock.mockResolvedValue({
      data: { success: false, error: "Unauthorized" },
      error: null,
    });

    const result = await screenCharity({
      charityProfileId: "cp-1",
      orgName: "Clean Org",
    });

    expect(result).toEqual({ ok: false, error: "Unauthorized" });
  });

  it("returns ok false when the network layer errors", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: { message: "network down" },
    });

    const result = await screenCharity({
      charityProfileId: "cp-1",
      orgName: "Clean Org",
    });

    expect(result).toEqual({ ok: false, error: "network down" });
  });
});

describe("getCharitySanctionsScreen", () => {
  const rpcMock = supabase.rpc as unknown as {
    mockReset: () => void;
    mockResolvedValue: (_v: { data: unknown; error: unknown }) => void;
  };

  const rawRow = {
    id: "screen-1",
    charity_profile_id: "cp-1",
    flow: "charity_onboarding",
    org_name: "Clean Org",
    officer_names: ["Behzad Mesri"],
    wallet_addresses: ["0xabc"],
    status: "flagged",
    result: {
      orgName: { queried: "Clean Org", matched: false },
      officers: [
        {
          queried: "Behzad Mesri",
          matched: true,
          matchedName: "MESRI, Behzad",
          matchedEntityNumber: "24003",
          matchedPrograms: ["CYBER2"],
        },
      ],
      wallets: [],
      flagged: true,
    },
    snapshot_at: "2026-10-25T00:00:00Z",
    created_at: "2026-10-25T01:00:00Z",
  };

  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("calls get_charity_sanctions_screen with the profile id", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });

    await getCharitySanctionsScreen("cp-1");

    expect(supabase.rpc).toHaveBeenCalledWith("get_charity_sanctions_screen", {
      p_charity_profile_id: "cp-1",
    });
  });

  it("returns null when the charity has no screen", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });

    const result = await getCharitySanctionsScreen("cp-1");

    expect(result).toBeNull();
  });

  it("maps the latest screen row to camelCase", async () => {
    rpcMock.mockResolvedValue({ data: [rawRow], error: null });

    const result = await getCharitySanctionsScreen("cp-1");

    expect(result).not.toBeNull();
    expect(result?.id).toBe("screen-1");
    expect(result?.charityProfileId).toBe("cp-1");
    expect(result?.status).toBe("flagged");
    expect(result?.officerNames).toEqual(["Behzad Mesri"]);
    expect(result?.orgName).toBe("Clean Org");
  });

  it("throws when the RPC returns an error", async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { message: "Access denied", code: "42501" },
    });

    await expect(getCharitySanctionsScreen("cp-1")).rejects.toThrow(
      "get_charity_sanctions_screen RPC failed",
    );
  });
});
