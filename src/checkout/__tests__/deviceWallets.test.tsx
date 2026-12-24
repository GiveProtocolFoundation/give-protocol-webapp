import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { initCheckoutI18n } from "../i18n";
import type { GooglePaymentsClient } from "../paypal/googlePay";
import type { FakeApple, FakeRequest } from "../testing/fakes";
import {
  fakeApple,
  fakeBackend,
  fakeGoogle,
  fakePayPal,
  orderReply,
} from "../testing/fakes";
import {
  CHARITY,
  DECLINED,
  fillForm,
  openForm,
  RECORDED,
  sentTo,
} from "../testing/page";

type GoogleCard = Awaited<ReturnType<GooglePaymentsClient["loadPaymentData"]>>;

const PAYMENT = { token: "apple-card", billingContact: { postalCode: "1" } };

/**
 * Start a backend that knows the charity and creates order A
 * @param capture - Answer to the capture
 * @returns Requests
 */
function backend(capture = RECORDED as { body: unknown }): FakeRequest[] {
  return fakeBackend({
    charity_profiles: [CHARITY],
    "paypal-create-order": [orderReply("A")],
    "paypal-capture-order": [capture],
  });
}

/** Press Google's button */
async function payWithGoogle(): Promise<void> {
  fireEvent.click(await screen.findByText("Donate with GPay"));
}

/**
 * Press Apple's button
 * @returns The button
 */
async function payWithApple(): Promise<void> {
  const button = await waitFor(() => {
    const found = document.querySelector("apple-pay-button");
    if (!found) throw new Error("No Apple Pay button");
    return found;
  });
  fireEvent.click(button);
}

/**
 * Read the sheet that was opened last
 * @param apple - The fake
 * @returns Sheet
 */
function openedSheet(apple: FakeApple): NonNullable<FakeApple["sheet"]> {
  if (!apple.sheet) throw new Error("No sheet was opened");
  return apple.sheet;
}

describe("Google Pay and Apple Pay", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows neither when the browser cannot use them", async () => {
    backend();
    fakeGoogle(false);
    fakeApple(false);
    await openForm(fakePayPal(["advanced_cards", "googlepay", "applepay"]));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.queryByText("Donate with GPay")).toBeNull();
    expect(document.querySelector("apple-pay-button")).toBeNull();
    expect(screen.getByRole("button", { name: /by card/ })).toBeTruthy();
  });

  it("does not load them when PayPal does not offer them", async () => {
    backend();
    const google = fakeGoogle();
    await openForm(fakePayPal(["advanced_cards"]));
    expect(google.environments).toEqual([]);
  });

  describe("Google Pay", () => {
    const eligible = ["advanced_cards", "googlepay"];

    it("opens at once with the total and takes the payment", async () => {
      const requests = backend();
      const google = fakeGoogle();
      const paypal = fakePayPal(eligible);
      await openForm(paypal);
      await payWithGoogle();
      expect(google.loadPaymentData).not.toHaveBeenCalled();
      expect(screen.getByText("Enter your full name.")).toBeTruthy();
      fillForm();
      await payWithGoogle();
      expect(google.loadPaymentData).toHaveBeenCalledTimes(1);
      expect(
        google.loadPaymentData.mock.calls[0][0].transactionInfo,
      ).toMatchObject({ totalPrice: "25.00", currencyCode: "USD" });
      expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
      expect(google.environments).toEqual(["TEST"]);
      expect(sentTo(requests, "paypal-create-order")[0].body.method).toBe(
        "google_pay",
      );
      expect(paypal.googlePay.initiatePayerAction).not.toHaveBeenCalled();
    });

    it("creates no order when the donor closes the sheet", async () => {
      const requests = backend();
      fakeGoogle().loadPaymentData.mockRejectedValue({
        statusCode: "CANCELED",
      });
      await openForm(fakePayPal(eligible));
      fillForm();
      await payWithGoogle();
      expect(await screen.findByText(/was cancelled/)).toBeTruthy();
      expect(sentTo(requests, "paypal-create-order")).toHaveLength(0);
    });

    it("ignores a sheet that is still open once the donor pays by card", async () => {
      const requests = backend();
      let finishGoogle: (card: GoogleCard) => void = jest.fn();
      /** Keep Google's sheet open */
      const keepOpen = (resolve: (card: GoogleCard) => void): void => {
        finishGoogle = resolve;
      };
      fakeGoogle().loadPaymentData.mockReturnValue(new Promise(keepOpen));
      const paypal = fakePayPal(eligible);
      await openForm(paypal);
      fillForm();
      await payWithGoogle();
      act(() => paypal.setCardValid(true));
      fireEvent.click(screen.getByRole("button", { name: /by card/ }));
      expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
      await act(() => {
        finishGoogle({
          paymentMethodData: { tokenizationData: { type: "T", token: "card" } },
        });
        return Promise.resolve();
      });
      expect(sentTo(requests, "paypal-create-order")).toHaveLength(1);
      expect(paypal.googlePay.confirmOrder).not.toHaveBeenCalled();
    });

    it("runs the bank's check and takes no payment when it fails", async () => {
      const requests = backend();
      fakeGoogle();
      const { googlePay, ...paypal } = fakePayPal(eligible);
      googlePay.confirmOrder.mockResolvedValue({
        status: "PAYER_ACTION_REQUIRED",
      });
      googlePay.initiatePayerAction
        .mockRejectedValueOnce(new Error("Closed"))
        .mockResolvedValue({});
      await openForm({ googlePay, ...paypal });
      fillForm();
      await payWithGoogle();
      expect(await screen.findByText(/bank couldn't confirm/)).toBeTruthy();
      expect(sentTo(requests, "paypal-capture-order")).toHaveLength(0);
      await payWithGoogle();
      expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
    });

    it("says so when PayPal refuses the card", async () => {
      const requests = backend();
      fakeGoogle();
      const paypal = fakePayPal(eligible);
      paypal.googlePay.confirmOrder.mockRejectedValue(new Error("Refused"));
      await openForm(paypal);
      fillForm();
      await payWithGoogle();
      expect(await screen.findByText(/was declined/)).toBeTruthy();
      expect(sentTo(requests, "paypal-capture-order")).toHaveLength(0);
    });
  });

  describe("Apple Pay", () => {
    const eligible = ["advanced_cards", "applepay"];

    it("opens at once with the total and takes the payment", async () => {
      const requests = backend();
      const apple = fakeApple();
      const paypal = fakePayPal(eligible);
      await openForm(paypal);
      await payWithApple();
      expect(apple.sheet).toBeUndefined();
      fillForm();
      await payWithApple();
      const sheet = openedSheet(apple);
      expect(sheet.begin).toHaveBeenCalledTimes(1);
      expect(apple.request).toMatchObject({
        currencyCode: "USD",
        total: { label: "Give Protocol", amount: "25.00" },
      });
      sheet.onvalidatemerchant?.({ validationURL: "https://apple.test" });
      await waitFor(() =>
        expect(sheet.completeMerchantValidation).toHaveBeenCalledWith(
          "merchant",
        ),
      );
      sheet.onpaymentauthorized?.({ payment: PAYMENT });
      expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
      expect(sheet.completePayment).toHaveBeenCalledWith({ status: 0 });
      expect(paypal.applePay.confirmOrder).toHaveBeenCalledWith({
        orderId: "A",
        ...PAYMENT,
      });
      expect(sentTo(requests, "paypal-create-order")[0].body.method).toBe(
        "apple_pay",
      );
    });

    it("shows a declined card on the sheet and on the page", async () => {
      backend(DECLINED);
      const apple = fakeApple();
      await openForm(fakePayPal(eligible));
      fillForm();
      await payWithApple();
      const sheet = openedSheet(apple);
      sheet.onpaymentauthorized?.({ payment: PAYMENT });
      expect(await screen.findByText(/was declined/)).toBeTruthy();
      await waitFor(() =>
        expect(sheet.completePayment).toHaveBeenCalledWith({ status: 1 }),
      );
    });

    it("takes no payment once the sheet is closed", async () => {
      const requests = backend();
      const apple = fakeApple();
      const paypal = fakePayPal(eligible);
      paypal.applePay.confirmOrder.mockImplementation(() => {
        openedSheet(apple).oncancel?.();
        return Promise.resolve({});
      });
      await openForm(paypal);
      fillForm();
      await payWithApple();
      openedSheet(apple).onpaymentauthorized?.({ payment: PAYMENT });
      expect(await screen.findByText(/was cancelled/)).toBeTruthy();
      expect(sentTo(requests, "paypal-capture-order")).toHaveLength(0);
    });

    it("closes the sheet when Apple does not know the site", async () => {
      backend();
      const apple = fakeApple();
      const paypal = fakePayPal(eligible);
      paypal.applePay.validateMerchant.mockRejectedValue(new Error("Unknown"));
      await openForm(paypal);
      fillForm();
      await payWithApple();
      const sheet = openedSheet(apple);
      sheet.onvalidatemerchant?.({ validationURL: "https://apple.test" });
      expect(
        await screen.findByText(/couldn't start the payment/),
      ).toBeTruthy();
      expect(sheet.abort).toHaveBeenCalledTimes(1);
    });
  });
});
