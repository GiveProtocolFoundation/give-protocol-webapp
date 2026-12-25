import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import React from "react";
import { ApplePayButton } from "../ApplePayButton";
import { GooglePayButton } from "../GooglePayButton";
import { initCheckoutI18n } from "../i18n";
import type { EligibleMethods } from "../paypal/types";
import {
  CHARITY_ID,
  config,
  fakeApple,
  fakeBackend,
  fakeGoogle,
  fakePayPal,
  type FakeRequest,
  type FakeSdk,
  orderReply,
} from "../testing/fakes";
import { fakeScripts, RECORDED, sentTo } from "../testing/page";
import {
  type Checkout,
  type ConfirmedGift,
  usePayPalCheckout,
} from "../usePayPalCheckout";

type Wallet = "googlePay" | "applePay";

const GIFT: ConfirmedGift = {
  request: {
    charityId: CHARITY_ID,
  } as unknown as ConfirmedGift["request"],
  totalMinor: 2500,
  charityName: "Green Earth",
  formUrl: "/checkout",
};
const ELIGIBLE: EligibleMethods = {
  isEligible: () => true,
  getDetails: () => ({ config: {} }),
};

/** Steps of the payment, as the page has them now */
let steps: Checkout;

/**
 * Both wallet buttons on the real payment steps
 * @param props - The fake SDK
 * @returns Buttons
 */
const Wallets: React.FC<{ paypal: FakeSdk }> = ({ paypal }) => {
  const checkout = usePayPalCheckout(config, GIFT);
  steps = checkout;
  const props = {
    sdk: paypal.sdk,
    eligible: ELIGIBLE,
    currency: "USD" as const,
    totalMinor: 2500,
    checkout,
    donorName: "Ana Donor",
    canPay: () => true,
    isMonthly: false,
    isBusy: checkout.state.phase !== "idle",
  };
  return (
    <>
      <GooglePayButton environment="TEST" {...props} />
      <ApplePayButton {...props} />
    </>
  );
};

/** A promise that the test settles */
interface Gate {
  opened: Promise<void>;
  open: () => void;
}

/**
 * Create a gate
 * @returns Gate, still closed
 */
function createGate(): Gate {
  const gate: Gate = { opened: Promise.resolve(), open: jest.fn() };
  /** Keep the function that opens the gate */
  const keep = (resolve: () => void): void => {
    gate.open = resolve;
  };
  gate.opened = new Promise<void>(keep);
  return gate;
}

/** Let every waiting step run */
async function settle(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
}

/**
 * Choose a card in the sheet of a wallet
 * @param wallet - Google Pay or Apple Pay
 * @param paypal - The fake SDK
 */
async function chooseCard(wallet: Wallet, paypal: FakeSdk): Promise<void> {
  fakeScripts();
  fakeGoogle();
  const apple = fakeApple();
  render(<Wallets paypal={paypal} />);
  await settle();
  if (wallet === "googlePay") {
    fireEvent.click(screen.getByText("Donate with GPay"));
    return;
  }
  const button = document.querySelector("apple-pay-button");
  if (!button) throw new Error("No Apple Pay button");
  fireEvent.click(button);
  act(() =>
    apple.sheet?.onpaymentauthorized?.({
      payment: { token: "apple-card", billingContact: {} },
    }),
  );
}

/** Start a payment by card, and wait for its order */
async function startCard(): Promise<void> {
  await act(async () => {
    await steps.start("card");
  });
}

/**
 * Check that only the card payment goes on
 * @param requests - Requests to the backend
 */
function expectOnlyCard(requests: FakeRequest[]): void {
  expect(sentTo(requests, "paypal-capture-order")).toHaveLength(0);
  expect(steps.state).toEqual({ phase: "approving", method: "card" });
}

describe.each<Wallet>(["googlePay", "applePay"])(
  "a late %s answer while a card payment is running",
  (wallet) => {
    let requests: FakeRequest[];

    beforeEach(() => {
      localStorage.clear();
      initCheckoutI18n();
      requests = fakeBackend({
        "paypal-create-order": [orderReply("WALLET"), orderReply("CARD")],
        "paypal-capture-order": [RECORDED],
      });
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("is not confirmed when its order comes too late", async () => {
      const gate = createGate();
      const answer = global.fetch;
      /** Hold back the answer to the first request */
      const slowFetch = (
        ...request: Parameters<typeof fetch>
      ): ReturnType<typeof fetch> => {
        global.fetch = answer;
        const reply = answer(...request);
        return gate.opened.then(() => reply);
      };
      global.fetch = slowFetch;
      const paypal = fakePayPal();
      await chooseCard(wallet, paypal);
      await waitFor(() =>
        expect(sentTo(requests, "paypal-create-order")).toHaveLength(1),
      );
      await startCard();
      gate.open();
      await settle();
      expect(paypal[wallet].confirmOrder).not.toHaveBeenCalled();
      expectOnlyCard(requests);
    });

    it("is not charged when PayPal confirms it too late", async () => {
      const gate = createGate();
      const paypal = fakePayPal();
      paypal[wallet].confirmOrder.mockImplementation(() =>
        gate.opened.then(() => ({ status: "APPROVED" })),
      );
      await chooseCard(wallet, paypal);
      await waitFor(() =>
        expect(paypal[wallet].confirmOrder).toHaveBeenCalledTimes(1),
      );
      await startCard();
      gate.open();
      await settle();
      expectOnlyCard(requests);
    });

    it("does not stop the card payment when PayPal refuses it", async () => {
      const gate = createGate();
      const paypal = fakePayPal();
      paypal[wallet].confirmOrder.mockImplementation(() =>
        gate.opened.then(() => Promise.reject(new Error("Refused"))),
      );
      await chooseCard(wallet, paypal);
      await waitFor(() =>
        expect(paypal[wallet].confirmOrder).toHaveBeenCalledTimes(1),
      );
      await startCard();
      gate.open();
      await settle();
      expectOnlyCard(requests);
    });
  },
);

describe("an order of an earlier attempt", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("is never charged, whichever method approves it", async () => {
    localStorage.clear();
    initCheckoutI18n();
    fakeScripts();
    fakeGoogle(false);
    fakeApple(false);
    const requests = fakeBackend({
      "paypal-create-order": [orderReply("OLD"), orderReply("NEW")],
      "paypal-capture-order": [RECORDED],
    });
    render(<Wallets paypal={fakePayPal()} />);
    await act(async () => {
      await steps.start("paypal");
    });
    await startCard();
    await act(async () => {
      expect(await steps.approve("paypal", "OLD")).toBe(false);
    });
    expectOnlyCard(requests);
    await act(async () => {
      expect(await steps.approve("card", "NEW")).toBe(true);
    });
    expect(sentTo(requests, "paypal-capture-order")).toHaveLength(1);
  });
});
