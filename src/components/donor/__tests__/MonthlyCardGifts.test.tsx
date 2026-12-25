import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { loadEnglishText } from "@/test-utils/englishText";
import {
  resetMockState,
  setMockResult,
  supabase,
} from "@/test-utils/supabaseMock";
import { MonthlyCardGifts } from "../MonthlyCardGifts";

const invoke = supabase.functions.invoke as unknown as jest.Mock<
  (_name: string, _options: unknown) => Promise<unknown>
>;

const gift = {
  id: "gift-1",
  recipient: "Test Charity",
  totalMinor: 3000,
  currency: "JPY",
  paymentMethod: "paypal",
  cardBrand: null,
  cardLastFour: null,
  status: "active",
  nextChargeAt: "2027-01-24T12:00:00Z",
  retryAt: "2027-01-27T12:00:00Z",
  isPaymentUnderway: false,
  canResume: false,
};
const other = { ...gift, id: "gift-2", recipient: "Other Charity" };

/**
 * Let the server answer the next request with these gifts
 * @param gifts - Gifts that are not cancelled
 */
function answerWith(gifts: unknown[]): void {
  invoke.mockResolvedValueOnce({ data: { success: true, gifts }, error: null });
}

describe("MonthlyCardGifts", () => {
  beforeEach(async () => {
    resetMockState();
    invoke.mockReset();
    await loadEnglishText();
  });

  it("shows nothing and calls no function for donors without one", async () => {
    setMockResult("fiat_subscriptions", { data: [], error: null });
    const { container } = render(<MonthlyCardGifts />);
    await waitFor(() =>
      expect(supabase.from).toHaveBeenCalledWith("fiat_subscriptions"),
    );
    expect(container).toBeEmptyDOMElement();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("lists the gifts and says when a failed payment is retried", async () => {
    setMockResult("fiat_subscriptions", { data: [{ id: "x" }], error: null });
    answerWith([gift]);
    render(<MonthlyCardGifts />);
    expect(
      await screen.findByText("¥3,000 every month · PayPal"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/failed\. We will try again on January 27, 2027\./),
    ).toBeInTheDocument();
  });

  it("keeps a cancelled gift on the page as confirmation", async () => {
    setMockResult("fiat_subscriptions", { data: [{ id: "x" }], error: null });
    answerWith([gift, other]);
    render(<MonthlyCardGifts />);
    fireEvent.click((await screen.findAllByText("Cancel monthly gift"))[0]);
    answerWith([other]);
    fireEvent.click(screen.getByText("Yes, cancel it"));
    expect(await screen.findByText(/^Cancelled\./)).toBeInTheDocument();
    expect(invoke).toHaveBeenLastCalledWith("manage-fiat-subscription", {
      body: { action: "cancel", giftId: "gift-1" },
    });
    expect(screen.getAllByText("Cancel monthly gift")).toHaveLength(1);
  });

  it("says so when the gifts cannot be loaded", async () => {
    setMockResult("fiat_subscriptions", { data: null, error: { code: "x" } });
    render(<MonthlyCardGifts />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We could not load your monthly gifts.",
    );
  });
});
