import { describe, it, expect, beforeEach } from "@jest/globals";
import { supabase } from "@/lib/supabase";
import {
  cardGiftDonor,
  type CharityCardGift,
  fetchCharityCardGifts,
} from "./charityCardGiftsService";

type JestMock = ReturnType<typeof import("@jest/globals").jest.fn>;
const mockRpc = supabase.rpc as JestMock;

const GIFT: CharityCardGift = {
  id: "g1",
  amount_cents: 2500,
  currency: "USD",
  created_at: "2027-01-02T00:00:00Z",
  payment_method: "card",
  status: "completed",
  disbursement_status: "pending",
  donor_name: null,
  donor_email: null,
};

describe("charityCardGiftsService", () => {
  beforeEach(() => {
    mockRpc.mockReset();
  });

  it("loads the gifts of the signed-in charity", async () => {
    mockRpc.mockResolvedValue({ data: [GIFT], error: null });
    expect(await fetchCharityCardGifts()).toEqual([GIFT]);
    expect(mockRpc).toHaveBeenCalledWith("charity_card_gifts");
  });

  it("returns no gifts when they cannot be loaded", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "no" } });
    expect(await fetchCharityCardGifts()).toEqual([]);
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await fetchCharityCardGifts()).toEqual([]);
  });

  it("names the donor only with shared details", () => {
    const name = "Ana Donor";
    const email = "ana@example.com";
    expect(cardGiftDonor(GIFT)).toBeNull();
    expect(cardGiftDonor({ ...GIFT, donor_email: email })).toBe(email);
    expect(
      cardGiftDonor({ ...GIFT, donor_name: name, donor_email: email }),
    ).toBe("Ana Donor (ana@example.com)");
  });
});
