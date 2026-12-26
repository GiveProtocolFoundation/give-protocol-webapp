import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  getCharityProfileByEin,
  getCharityWalletAddress,
  fetchCharityProfileAssets,
  fetchCharityProfileAssetsByEin,
  claimCharityProfileBySignerEmail,
  claimCharityProfileForUser,
  readPendingClaim,
} from "./charityProfileService";

describe("charityProfileService", () => {
  beforeEach(() => {
    (supabase.rpc as ReturnType<typeof jest.fn>).mockReset();
    (supabase.functions.invoke as ReturnType<typeof jest.fn>).mockReset();
  });

  describe("getCharityProfileByEin", () => {
    it("should return null for empty EIN without calling RPC", async () => {
      const result = await getCharityProfileByEin("");
      expect(result).toBeNull();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("should return null for whitespace-only EIN without calling RPC", async () => {
      const result = await getCharityProfileByEin("   ");
      expect(result).toBeNull();
      expect(supabase.rpc).not.toHaveBeenCalled();
    });

    it("should call RPC with trimmed EIN and return the profile", async () => {
      const mockProfile = {
        id: "abc-123",
        ein: "123456789",
        name: "Test Charity",
        status: "unclaimed",
        nominations_count: 0,
        interested_donors_count: 0,
      };
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: [mockProfile],
        error: null,
      });

      const result = await getCharityProfileByEin("  123456789  ");

      expect(supabase.rpc).toHaveBeenCalledWith(
        "get_or_create_charity_profile",
        {
          lookup_ein: "123456789",
        },
      );
      expect(result).toEqual(mockProfile);
    });

    it("should return null when RPC returns empty array", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: [],
        error: null,
      });

      const result = await getCharityProfileByEin("999999999");
      expect(result).toBeNull();
    });

    it("should return null when RPC returns null data", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: null,
        error: null,
      });

      const result = await getCharityProfileByEin("123456789");
      expect(result).toBeNull();
    });

    it("should return null on RPC error", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: null,
        error: { message: "RPC failed" },
      });

      const result = await getCharityProfileByEin("123456789");
      expect(result).toBeNull();
    });

    it("should return null when RPC throws", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockRejectedValue(
        new Error("Network error"),
      );

      const result = await getCharityProfileByEin("123456789");
      expect(result).toBeNull();
    });
  });

  describe("getCharityWalletAddress", () => {
    type JestFn = ReturnType<typeof jest.fn>;
    let mockFrom: JestFn;

    beforeEach(() => {
      mockFrom = supabase.from as JestFn;
      mockFrom.mockReset();
    });

    it("should return null for empty userId without calling from", async () => {
      const result = await getCharityWalletAddress("");
      expect(result).toBeNull();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("should return wallet address when found", async () => {
      const mockMaybeSingle = jest.fn().mockResolvedValue({
        data: { wallet_address: "0xabc123" },
        error: null,
      });
      const mockEq = jest
        .fn()
        .mockReturnValue({ maybeSingle: mockMaybeSingle });
      const mockSelect = jest.fn().mockReturnValue({ eq: mockEq });
      mockFrom.mockReturnValueOnce({ select: mockSelect });

      const result = await getCharityWalletAddress("user-1");

      expect(result).toBe("0xabc123");
      expect(mockFrom).toHaveBeenCalledWith("charity_profiles");
      expect(mockSelect).toHaveBeenCalledWith("wallet_address");
      expect(mockEq).toHaveBeenCalledWith("claimed_by", "user-1");
    });

    it("should return null when wallet_address is null", async () => {
      const mockMaybeSingle = jest.fn().mockResolvedValue({
        data: { wallet_address: null },
        error: null,
      });
      mockFrom.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ maybeSingle: mockMaybeSingle }),
        }),
      });

      const result = await getCharityWalletAddress("user-1");
      expect(result).toBeNull();
    });

    it("should return null when no profile found", async () => {
      const mockMaybeSingle = jest
        .fn()
        .mockResolvedValue({ data: null, error: null });
      mockFrom.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ maybeSingle: mockMaybeSingle }),
        }),
      });

      const result = await getCharityWalletAddress("user-1");
      expect(result).toBeNull();
    });

    it("should return null on Supabase error", async () => {
      const mockMaybeSingle = jest.fn().mockResolvedValue({
        data: null,
        error: { message: "DB error" },
      });
      mockFrom.mockReturnValueOnce({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ maybeSingle: mockMaybeSingle }),
        }),
      });

      const result = await getCharityWalletAddress("user-1");
      expect(result).toBeNull();
    });

    it("should return null when from throws", async () => {
      mockFrom.mockImplementationOnce(() => {
        throw new Error("Network error");
      });

      const result = await getCharityWalletAddress("user-1");
      expect(result).toBeNull();
    });
  });

  describe("fetchCharityProfileAssets", () => {
    type JestFn = ReturnType<typeof jest.fn>;
    let mockFrom: JestFn;

    function mockOnce(result: { data: unknown; error: unknown }) {
      const maybeSingle = jest.fn().mockResolvedValue(result);
      const eq = jest.fn().mockReturnValue({ maybeSingle });
      const select = jest.fn().mockReturnValue({ eq });
      mockFrom.mockReturnValueOnce({ select });
      return { select, eq, maybeSingle };
    }

    beforeEach(() => {
      mockFrom = supabase.from as JestFn;
      mockFrom.mockReset();
    });

    it("returns null for empty userId without calling supabase", async () => {
      const result = await fetchCharityProfileAssets("");
      expect(result).toBeNull();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("returns mapped assets when the full select succeeds", async () => {
      const chain = mockOnce({
        data: {
          id: "cp-1",
          name: "Test Charity",
          ein: "12-3456789",
          logo_url: "https://l.test/l.png",
          banner_image_url: "https://l.test/b.png",
          claimed_by: "user-1",
        },
        error: null,
      });

      const result = await fetchCharityProfileAssets("user-1");

      expect(result).toEqual({
        id: "cp-1",
        name: "Test Charity",
        ein: "12-3456789",
        logoUrl: "https://l.test/l.png",
        bannerImageUrl: "https://l.test/b.png",
        claimedByUserId: "user-1",
      });
      expect(chain.select).toHaveBeenCalledWith(
        "id, name, ein, logo_url, banner_image_url, claimed_by",
      );
    });

    it("returns null when no row exists and there is no error", async () => {
      mockOnce({ data: null, error: null });
      const result = await fetchCharityProfileAssets("user-1");
      expect(result).toBeNull();
    });

    it("falls back to the narrower select on a 42703 undefined-column error", async () => {
      const firstChain = mockOnce({
        data: null,
        error: {
          code: "42703",
          message: "column banner_image_url does not exist",
        },
      });
      const fallbackChain = mockOnce({
        data: {
          id: "cp-1",
          name: "Test Charity",
          ein: "12-3456789",
          logo_url: "https://l.test/l.png",
          claimed_by: "user-1",
        },
        error: null,
      });

      const result = await fetchCharityProfileAssets("user-1");

      expect(result).toEqual({
        id: "cp-1",
        name: "Test Charity",
        ein: "12-3456789",
        logoUrl: "https://l.test/l.png",
        bannerImageUrl: null,
        claimedByUserId: "user-1",
      });
      expect(firstChain.select).toHaveBeenCalledWith(
        "id, name, ein, logo_url, banner_image_url, claimed_by",
      );
      expect(fallbackChain.select).toHaveBeenCalledWith(
        "id, name, ein, logo_url, claimed_by",
      );
    });

    it("falls back when the error message mentions banner_image_url without a 42703 code", async () => {
      mockOnce({
        data: null,
        error: { message: "PostgREST: banner_image_url problem" },
      });
      mockOnce({
        data: {
          ein: "12-3456789",
          logo_url: null,
          claimed_by: "user-1",
        },
        error: null,
      });

      const result = await fetchCharityProfileAssets("user-1");
      expect(result?.bannerImageUrl).toBeNull();
      expect(result?.logoUrl).toBeNull();
    });

    it("returns null when the fallback select also errors", async () => {
      mockOnce({
        data: null,
        error: { code: "42703", message: "x" },
      });
      mockOnce({
        data: null,
        error: { message: "still broken" },
      });

      const result = await fetchCharityProfileAssets("user-1");
      expect(result).toBeNull();
    });

    it("returns null when the fallback select finds no row", async () => {
      mockOnce({
        data: null,
        error: { code: "42703", message: "x" },
      });
      mockOnce({ data: null, error: null });

      const result = await fetchCharityProfileAssets("user-1");
      expect(result).toBeNull();
    });

    it("returns null when the initial error is unrelated", async () => {
      mockOnce({ data: null, error: { code: "PGRST500", message: "boom" } });
      const result = await fetchCharityProfileAssets("user-1");
      expect(result).toBeNull();
      // Should not retry on an unrelated error
      expect(mockFrom).toHaveBeenCalledTimes(1);
    });

    it("returns null when supabase.from throws", async () => {
      mockFrom.mockImplementationOnce(() => {
        throw new Error("network");
      });
      const result = await fetchCharityProfileAssets("user-1");
      expect(result).toBeNull();
    });
  });

  describe("fetchCharityProfileAssetsByEin", () => {
    type JestFn = ReturnType<typeof jest.fn>;
    let mockFrom: JestFn;

    function mockOnce(result: { data: unknown; error: unknown }) {
      const maybeSingle = jest.fn().mockResolvedValue(result);
      const eq = jest.fn().mockReturnValue({ maybeSingle });
      const select = jest.fn().mockReturnValue({ eq });
      mockFrom.mockReturnValueOnce({ select });
      return { select, eq };
    }

    beforeEach(() => {
      mockFrom = supabase.from as JestFn;
      mockFrom.mockReset();
    });

    it("returns null for empty ein", async () => {
      const result = await fetchCharityProfileAssetsByEin("");
      expect(result).toBeNull();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("returns null for whitespace-only ein", async () => {
      const result = await fetchCharityProfileAssetsByEin("   ");
      expect(result).toBeNull();
      expect(mockFrom).not.toHaveBeenCalled();
    });

    it("returns mapped assets when found by EIN", async () => {
      const chain = mockOnce({
        data: {
          ein: "98-7654321",
          logo_url: "https://l.test/logo.png",
          banner_image_url: null,
          claimed_by: null,
        },
        error: null,
      });

      const result = await fetchCharityProfileAssetsByEin("98-7654321");

      expect(result).toEqual({
        ein: "98-7654321",
        logoUrl: "https://l.test/logo.png",
        bannerImageUrl: null,
        claimedByUserId: null,
      });
      expect(chain.eq).toHaveBeenCalledWith("ein", "98-7654321");
    });

    it("returns null when no row found", async () => {
      mockOnce({ data: null, error: null });
      const result = await fetchCharityProfileAssetsByEin("00-0000000");
      expect(result).toBeNull();
    });

    it("returns null when supabase.from throws", async () => {
      mockFrom.mockImplementationOnce(() => {
        throw new Error("network");
      });
      const result = await fetchCharityProfileAssetsByEin("12-3456789");
      expect(result).toBeNull();
    });
  });

  describe("claimCharityProfileBySignerEmail", () => {
    beforeEach(() => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockReset();
    });

    it("calls the claim_charity_profile_by_signer_email RPC with no params", async () => {
      const mockRow = {
        id: "cp-1",
        name: "My Charity",
        ein: "12-3456789",
        logo_url: "https://l.test/logo.png",
        banner_image_url: null,
        claimed_by: "user-1",
      };
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: [mockRow],
        error: null,
      });

      const result = await claimCharityProfileBySignerEmail();

      expect(supabase.rpc).toHaveBeenCalledWith(
        "claim_charity_profile_by_signer_email",
      );
      expect(result).toEqual({
        id: "cp-1",
        name: "My Charity",
        ein: "12-3456789",
        logoUrl: "https://l.test/logo.png",
        bannerImageUrl: null,
        claimedByUserId: "user-1",
      });
    });

    it("returns null when RPC returns empty array (no matching profile)", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: [],
        error: null,
      });

      const result = await claimCharityProfileBySignerEmail();
      expect(result).toBeNull();
    });

    it("returns null when RPC returns null data", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: null,
        error: null,
      });

      const result = await claimCharityProfileBySignerEmail();
      expect(result).toBeNull();
    });

    it("returns null on RPC error (column SELECT denied for non-owner)", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockResolvedValue({
        data: null,
        error: {
          message: "permission denied for column authorized_signer_email",
        },
      });

      const result = await claimCharityProfileBySignerEmail();
      expect(result).toBeNull();
    });

    it("returns null when RPC throws", async () => {
      (supabase.rpc as ReturnType<typeof jest.fn>).mockRejectedValue(
        new Error("Network error"),
      );

      const result = await claimCharityProfileBySignerEmail();
      expect(result).toBeNull();
    });
  });

  describe("readPendingClaim", () => {
    const claim = {
      ein: "123456789",
      signerName: "Jane Doe",
      signerEmail: "jane@example.com",
      publicContactEmail: null,
      secondContactName: "John Smith",
      secondContactEmail: "john@example.com",
    };

    it("returns the claim saved at sign-up", () => {
      expect(readPendingClaim({ pending_claim: claim })).toEqual(claim);
    });

    it("returns null when nothing is saved", () => {
      expect(readPendingClaim(null)).toBeNull();
      expect(readPendingClaim({})).toBeNull();
      expect(readPendingClaim({ pending_claim: null })).toBeNull();
    });

    it("returns null when a required field is missing", () => {
      expect(
        readPendingClaim({ pending_claim: { ...claim, signerName: " " } }),
      ).toBeNull();
    });
  });

  describe("claimCharityProfileForUser", () => {
    const params = {
      ein: "12-3456789",
      signerName: "Jane Doe",
      signerEmail: "jane@example.com",
      signerPhone: null,
      publicContactEmail: null,
      secondContactName: "John Smith",
      secondContactEmail: "john@example.com",
    };

    it("returns an error for empty EIN without calling charity-claim", async () => {
      const result = await claimCharityProfileForUser({ ...params, ein: "  " });
      expect(result).toEqual({
        profile: null,
        error: "Charity EIN is required.",
      });
      expect(supabase.functions.invoke).not.toHaveBeenCalled();
    });

    it("invokes charity-claim Edge Function and returns the claimed profile", async () => {
      const row = { id: "cp-1", ein: "12-3456789", name: "Test Charity" };
      (
        supabase.functions.invoke as ReturnType<typeof jest.fn>
      ).mockResolvedValue({
        data: {
          success: true,
          profile: row,
          screening: {
            status: "passed",
            flagged: false,
            snapshotAt: "2026-12-07T00:00:00Z",
            recorded: true,
          },
        },
        error: null,
      });

      const result = await claimCharityProfileForUser(params);

      expect(supabase.functions.invoke).toHaveBeenCalledWith("charity-claim", {
        body: {
          ein: "12-3456789",
          signerName: "Jane Doe",
          signerEmail: "jane@example.com",
          signerPhone: null,
          publicContactEmail: null,
          secondContactName: "John Smith",
          secondContactEmail: "john@example.com",
        },
      });
      expect(result.profile).toEqual(row);
      expect(result.error).toBeNull();
    });

    it("extracts structured JSON error from Edge Function HTTP error context", async () => {
      (
        supabase.functions.invoke as ReturnType<typeof jest.fn>
      ).mockResolvedValue({
        data: null,
        error: {
          message: "Edge Function returned a non-2xx status code",
          context: {
            json: () =>
              Promise.resolve({
                success: false,
                error: "Charity profile is already claimed (status: verified)",
              }),
          },
        },
      });

      const result = await claimCharityProfileForUser(params);

      expect(result.profile).toBeNull();
      expect(result.error).toBe(
        "Charity profile is already claimed (status: verified)",
      );
    });

    it("falls back to wrapper error message when context is absent", async () => {
      (
        supabase.functions.invoke as ReturnType<typeof jest.fn>
      ).mockResolvedValue({
        data: null,
        error: {
          message: "Function invocation failed",
        },
      });

      const result = await claimCharityProfileForUser(params);

      expect(result.profile).toBeNull();
      expect(result.error).toBe("Function invocation failed");
    });

    it("returns error when charity-claim responds with success: false", async () => {
      (
        supabase.functions.invoke as ReturnType<typeof jest.fn>
      ).mockResolvedValue({
        data: { success: false, error: "Charity profile not found" },
        error: null,
      });

      const result = await claimCharityProfileForUser(params);

      expect(result.profile).toBeNull();
      expect(result.error).toBe("Charity profile not found");
    });

    it("returns the exception message when invoke throws", async () => {
      (
        supabase.functions.invoke as ReturnType<typeof jest.fn>
      ).mockRejectedValue(new Error("Network error"));

      const result = await claimCharityProfileForUser(params);

      expect(result.profile).toBeNull();
      expect(result.error).toBe("Network error");
    });
  });
});
