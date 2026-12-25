import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CheckoutPage } from "../CheckoutPage";
import { initCheckoutI18n } from "../i18n";
import {
  CHARITY_ID,
  config,
  fakeApple,
  fakeBackend,
  fakeGoogle,
  fakePayPal,
  orderReply,
} from "../testing/fakes";
import { CHARITY, fillForm, openForm, RECORDED, sentTo } from "../testing/page";

const ALL_METHODS = [
  "paypal",
  "venmo",
  "advanced_cards",
  "googlepay",
  "applepay",
];
const MONTHLY_BUTTON = "Donate $25.00 monthly by card";

/**
 * Answer of paypal-capture-order for the first payment
 * @param status - Status of the monthly gift
 * @returns Reply
 */
function started(status: string) {
  return {
    body: {
      ...RECORDED.body,
      monthly: { status, nextChargeAt: "2027-01-24T04:40:00Z" },
    },
  };
}

/** Choose a monthly gift */
function chooseMonthly(): void {
  fireEvent.click(screen.getByLabelText("Monthly"));
}

/** Agree to the monthly payments */
function agree(): void {
  fireEvent.click(screen.getByLabelText(/charges \$25\.00 today/));
}

describe("monthly gifts", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("asks for agreement, saves the card and names the next payment", async () => {
    const requests = fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A")],
      "paypal-capture-order": [started("active")],
    });
    const paypal = fakePayPal();
    await openForm(paypal);
    chooseMonthly();
    fillForm();
    const pay = await screen.findByRole("button", { name: MONTHLY_BUTTON });
    act(() => paypal.setCardValid(true));
    fireEvent.click(pay);
    expect(screen.getByText(/agree to the monthly payments/)).toBeTruthy();
    expect(sentTo(requests, "paypal-create-order")).toHaveLength(0);

    agree();
    fireEvent.click(pay);
    expect(
      await screen.findByText(/next payment is on January 24, 2027/),
    ).toBeTruthy();
    expect(sentTo(requests, "paypal-create-order")[0].body).toMatchObject({
      method: "card",
      donationType: "subscription",
      monthlyTerms: { version: "monthly-v1", locale: "en" },
    });
  });

  it("asks again when the amount changes", async () => {
    fakeBackend({ charity_profiles: [CHARITY] });
    await openForm(fakePayPal());
    chooseMonthly();
    agree();
    fireEvent.change(screen.getByLabelText("Gift amount"), {
      target: { value: "50" },
    });
    const box = screen.getByLabelText<HTMLInputElement>(/charges \$50\.00/);
    expect(box.checked).toBe(false);
  });

  it("offers only card and PayPal, and saves the PayPal account", async () => {
    fakeGoogle();
    fakeApple();
    fakeBackend({ charity_profiles: [CHARITY] });
    const paypal = fakePayPal(ALL_METHODS);
    await openForm(paypal);
    expect(document.querySelector("venmo-button")).toBeTruthy();
    expect(paypal.wallet.callbacks).toBeTruthy();
    chooseMonthly();
    await screen.findByRole("button", { name: MONTHLY_BUTTON });
    expect(document.querySelector("venmo-button")).toBeNull();
    expect(document.querySelector("apple-pay-button")).toBeNull();
    expect(screen.queryByText("Donate with GPay")).toBeNull();
    expect(document.querySelector("paypal-button")).toBeTruthy();
    expect(paypal.wallet.callbacks?.savePayment).toBe(true);
  });

  it("does not name a date while PayPal has not saved the method", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A")],
      "paypal-capture-order": [started("awaiting_token")],
    });
    const paypal = fakePayPal();
    await openForm(paypal);
    chooseMonthly();
    fillForm();
    agree();
    const pay = await screen.findByRole("button", { name: MONTHLY_BUTTON });
    act(() => paypal.setCardValid(true));
    fireEvent.click(pay);
    expect(await screen.findByText(/still setting up/)).toBeTruthy();
    expect(screen.queryByText(/next payment/)).toBeNull();
  });

  it("is hidden while it is switched off, also from a link", async () => {
    fakeBackend({ charity_profiles: [CHARITY] });
    window.history.replaceState(
      null,
      "",
      `/checkout?charity=${CHARITY_ID}&amount=25&frequency=monthly`,
    );
    render(<CheckoutPage config={{ ...config, hasMonthly: false }} />);
    expect(await screen.findByText(/one-time payment/)).toBeTruthy();
    expect(screen.queryByLabelText("Monthly")).toBeNull();
  });
});
