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
import { CheckoutPage } from "../CheckoutPage";
import { initCheckoutI18n } from "../i18n";
import type { PayPalNamespace } from "../paypal/types";
import { findOrder, storeOrder } from "../storedOrders";
import {
  CHARITY_ID,
  config,
  fakeBackend,
  type FakeRequest,
  fakePayPal,
  type FakeSdk,
  orderReply,
  storedOrder,
} from "../testing/fakes";

const RECORDED = {
  body: { status: "recorded", totalMinor: 2500, currency: "USD" },
};
const DECLINED = { body: { status: "failed", reason: "declined" } };
const CHARITY = { body: [{ name: "Green Earth" }] };

/** The SDK is loaded once per page, so all tests share this object */
let currentSdk: FakeSdk;
const namespace: PayPalNamespace = {
  createInstance: () => Promise.resolve(currentSdk.sdk),
};

/**
 * Open the page at an address
 * @param path - Path and query
 */
function open(path: string): void {
  window.history.replaceState(null, "", path);
  render(<CheckoutPage config={config} />);
}

/**
 * Open the form for a $25 gift with a fake PayPal SDK
 * @param paypal - The fake
 * @param path - Path and query of the gift
 */
async function openForm(
  paypal: FakeSdk,
  path = `/checkout?charity=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
): Promise<void> {
  currentSdk = paypal;
  window.paypal = namespace;
  // jsdom loads no scripts: report every added script as loaded.
  /** Report a script as loaded */
  const append = <Added extends Node>(node: Added): Added => {
    setTimeout(() => node.dispatchEvent(new Event("load")));
    return node;
  };
  jest.spyOn(document.head, "appendChild").mockImplementation(append);
  open(path);
  await screen.findByText(/one-time payment/);
  await waitFor(() =>
    expect(screen.queryByText("Loading the payment options…")).toBeNull(),
  );
}

/** Fill in everything except the card */
function fillForm(): void {
  fireEvent.change(screen.getByLabelText("Full name"), {
    target: { value: "Ana Donor" },
  });
  fireEvent.change(screen.getByLabelText("Email for your receipt"), {
    target: { value: "ana@example.com" },
  });
  fireEvent.click(screen.getByLabelText(/16 years/));
  fireEvent.click(
    screen.getByLabelText(/links me to (Green Earth|Give Protocol)/),
  );
}

/** Press the card button */
function payByCard(): void {
  fireEvent.click(screen.getByRole("button", { name: /by card/ }));
}

/**
 * Requests to one function
 * @param requests - All requests
 * @param path - Name of the function
 * @returns Matching requests
 */
function sentTo(requests: FakeRequest[], path: string): FakeRequest[] {
  return requests.filter((request) => request.path === path);
}

describe("CheckoutPage", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("stays closed without settings", () => {
    render(<CheckoutPage config={null} />);
    expect(screen.getByRole("status").textContent).toMatch(
      /isn't taking gifts yet.*not been charged/,
    );
    expect(screen.getByRole("link").getAttribute("href")).toBe("/");
  });

  it("says so when the link names no charity", async () => {
    fakeBackend({ charity_profiles: [{ body: [] }] });
    open("/checkout?amount=25");
    expect(await screen.findByText(/doesn't name a charity/)).toBeTruthy();
  });

  it("shows what is missing and creates no order", async () => {
    const requests = fakeBackend({ charity_profiles: [CHARITY] });
    await openForm(fakePayPal());
    payByCard();
    expect(screen.getByText("Enter your full name.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Full name"));
    fillForm();
    payByCard();
    expect(screen.getByText(/Check the card number/)).toBeTruthy();
    expect(sentTo(requests, "paypal-create-order")).toHaveLength(0);
  });

  it("creates a new order after a declined card", async () => {
    const requests = fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A"), orderReply("B")],
      "paypal-capture-order": [DECLINED, RECORDED],
    });
    const paypal = fakePayPal();
    await openForm(paypal);
    fillForm();
    act(() => paypal.setCardValid(true));
    payByCard();
    expect(
      await screen.findByText(/was declined.*You have not been charged/),
    ).toBeTruthy();
    payByCard();
    expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
    expect(paypal.submittedOrders).toEqual(["A", "B"]);
    expect(sentTo(requests, "paypal-create-order")[0].body).toEqual({
      method: "card",
      giftMinor: 2500,
      currency: "USD",
      coverFees: false,
      givingType: "direct",
      charityId: CHARITY_ID,
      donor: { name: "Ana Donor", email: "ana@example.com" },
      art9Consent: { version: "art9-donation-v1", locale: "en" },
    });
    expect(window.location.search).toBe("?token=B");
  });

  it("sends a fund gift with the Foundation as the recipient", async () => {
    const requests = fakeBackend({
      portfolio_funds: [{ body: [{ name: "Green Fund" }] }],
      "paypal-create-order": [orderReply("A")],
      "paypal-capture-order": [RECORDED],
    });
    const paypal = fakePayPal();
    await openForm(
      paypal,
      `/checkout?fund=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
    );
    expect(
      screen.getAllByText(/Give Protocol Foundation \(Green Fund\)/).length,
    ).toBeGreaterThan(0);
    fillForm();
    act(() => paypal.setCardValid(true));
    payByCard();
    expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
    const [{ body }] = sentTo(requests, "paypal-create-order");
    expect(body).toMatchObject({ givingType: "cef", fundId: CHARITY_ID });
    expect(body).not.toHaveProperty("charityId");
  });

  it("takes no payment when the bank check fails or is closed", async () => {
    const requests = fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A")],
    });
    const paypal = fakePayPal();
    paypal.cardResults.push(
      { state: "canceled" },
      { state: "failed", data: { liabilityShift: "NO" } },
    );
    await openForm(paypal);
    fillForm();
    act(() => paypal.setCardValid(true));
    payByCard();
    expect(await screen.findByText(/was cancelled/)).toBeTruthy();
    payByCard();
    expect(await screen.findByText(/bank couldn't confirm/)).toBeTruthy();
    expect(sentTo(requests, "paypal-capture-order")).toHaveLength(0);
  });

  it("stops when the server's total is not the one shown", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A", 2600)],
    });
    const paypal = fakePayPal();
    await openForm(paypal);
    fillForm();
    act(() => paypal.setCardValid(true));
    payByCard();
    expect(await screen.findByText(/couldn't start the payment/)).toBeTruthy();
    expect(paypal.submittedOrders).toEqual([]);
  });

  it("opens PayPal at once and ignores errors while it takes the payment", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      "paypal-create-order": [orderReply("A")],
      "paypal-capture-order": [RECORDED],
    });
    const paypal = fakePayPal(["paypal"]);
    paypal.startWallet.mockReturnValue(new Promise(jest.fn()));
    await openForm(paypal);
    const button = document.querySelector("paypal-button");
    if (!button) throw new Error("No PayPal button");
    fillForm();
    fireEvent.click(button);
    // Synchronous, or the browser would block the pop-up.
    expect(paypal.startWallet).toHaveBeenCalledTimes(1);
    const [options, order] = paypal.startWallet.mock.calls[0];
    expect(options).toEqual({ presentationMode: "auto" });
    await act(async () => {
      const { orderId } = await order;
      const approval = paypal.wallet.callbacks?.onApprove({ orderId });
      paypal.wallet.callbacks?.onError(new Error("Window closed"));
      await approval;
    });
    expect(screen.getByText(/payment of \$25\.00/)).toBeTruthy();
  });
});

describe("Return from PayPal", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
  });

  it("takes the payment of an order from this browser", async () => {
    const requests = fakeBackend({ "paypal-capture-order": [RECORDED] });
    storeOrder(storedOrder);
    open("/checkout/return?token=ORDER-1&PayerID=X");
    expect(await screen.findByText(/\$25\.00 for Green Earth/)).toBeTruthy();
    expect(requests[0].body.checkoutToken).toBe("token-1");
  });

  it("does nothing for a cancelled payment and offers the same gift", () => {
    const requests = fakeBackend({});
    storeOrder(storedOrder);
    open("/checkout/return?cancelled=1&token=ORDER-1");
    expect(screen.getByText(/cancelled.*not been charged/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Try again" }).getAttribute("href"),
    ).toBe(storedOrder.formUrl);
    expect(requests).toHaveLength(0);
  });

  it("does not claim that an unknown payment was not charged", () => {
    open("/checkout/return?token=OTHER");
    expect(screen.getByRole("status").textContent).toMatch(/no record/);
    expect(document.body.textContent).not.toMatch(/not been charged/);
  });

  it("forgets orders that the server no longer accepts", () => {
    const expiresAt = new Date(0).toISOString();
    storeOrder({ ...storedOrder, orderId: "OLD", expiresAt });
    expect(findOrder("OLD")).toBeUndefined();
  });
});
