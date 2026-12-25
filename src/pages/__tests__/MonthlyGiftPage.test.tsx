import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { loadEnglishText } from "@/test-utils/englishText";
import type { MonthlyGift } from "@/services/monthlyGiftService";
import { takeMonthlyGiftToken } from "@/utils/monthlyGiftToken";
import MonthlyGiftPage from "../MonthlyGiftPage";

const gift: MonthlyGift = {
  id: "gift-1",
  recipient: "Give Protocol Foundation",
  totalMinor: 2606,
  currency: "USD",
  paymentMethod: "card",
  cardBrand: "VISA",
  cardLastFour: "1111",
  status: "active",
  nextChargeAt: "2027-01-24T00:30:00Z",
  retryAt: null,
  isPaymentUnderway: false,
  canResume: false,
};

const fetchMock = jest.fn<typeof fetch>();

/**
 * Let the server answer the next request
 * @param answer - Response body
 */
function answerWith(answer: unknown): void {
  fetchMock.mockResolvedValueOnce({
    json: () => Promise.resolve(answer),
  } as Response);
}

/**
 * Read the body of a request
 * @param index - Number of the request, from 0
 * @returns Request body
 */
function requestBody(index: number): unknown {
  return JSON.parse(String(fetchMock.mock.calls[index][1]?.body));
}

/** Open the page the way an email link does */
function openLink(): void {
  window.history.replaceState(null, "", "/monthly-gift#gift-1.cancel.abc");
  takeMonthlyGiftToken();
  render(<MonthlyGiftPage />);
}

describe("MonthlyGiftPage", () => {
  beforeEach(async () => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/monthly-gift");
    await loadEnglishText();
  });

  it("shows the gift, changes nothing and hides the token", async () => {
    answerWith({ success: true, gifts: [gift] });
    openLink();
    expect(window.location.hash).toBe("");
    expect(
      await screen.findByText("Give Protocol Foundation"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("$26.06 every month · VISA •••• 1111"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The next payment is on January 24, 2027."),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestBody(0)).toEqual({
      action: "list",
      token: "gift-1.cancel.abc",
    });
  });

  it("cancels only after a second press", async () => {
    answerWith({ success: true, gifts: [gift] });
    openLink();
    fireEvent.click(await screen.findByText("Cancel monthly gift"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    answerWith({
      success: true,
      gifts: [{ ...gift, status: "cancelled", isPaymentUnderway: true }],
    });
    fireEvent.click(screen.getByText("Yes, cancel it"));
    expect(
      await screen.findByText(/Cancelled\. .* may still complete\./),
    ).toBeInTheDocument();
    expect(requestBody(1)).toEqual({
      action: "cancel",
      token: "gift-1.cancel.abc",
    });
    expect(screen.queryByText("Cancel monthly gift")).not.toBeInTheDocument();
  });

  it("keeps the gift when the donor changes their mind", async () => {
    answerWith({ success: true, gifts: [gift] });
    openLink();
    fireEvent.click(await screen.findByText("Cancel monthly gift"));
    fireEvent.click(screen.getByText("Keep it"));
    expect(screen.getByText("Cancel monthly gift")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("restarts a paused gift", async () => {
    answerWith({
      success: true,
      gifts: [
        { ...gift, status: "paused", nextChargeAt: null, canResume: true },
      ],
    });
    openLink();
    answerWith({ success: true, gifts: [gift] });
    fireEvent.click(await screen.findByText("Restart monthly gift"));
    expect(await screen.findByText(/The next payment is on/)).toBeVisible();
    expect(requestBody(1)).toMatchObject({ action: "resume" });
  });

  it("says so when cancelling fails, and still offers it", async () => {
    answerWith({ success: true, gifts: [gift] });
    openLink();
    fireEvent.click(await screen.findByText("Cancel monthly gift"));
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByText("Yes, cancel it"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That did not work. Please try again.",
    );
    await waitFor(() =>
      expect(screen.getByText("Yes, cancel it")).toBeEnabled(),
    );
  });

  it("explains a link that does not work", async () => {
    answerWith({ success: false, error: "This link is not valid" });
    openLink();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This link does not work.",
    );
  });

  it("asks the server nothing when opened without a link", () => {
    render(<MonthlyGiftPage />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
