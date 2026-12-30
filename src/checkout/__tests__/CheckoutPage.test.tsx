import { beforeEach, describe, expect, it } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";
import { CheckoutPage } from "../CheckoutPage";
import { initCheckoutI18n } from "../i18n";
import { findOrder, storeOrder } from "../storedOrders";
import {
  CHARITY_ID,
  fakeBackend,
  orderReply,
  storedOrder,
} from "../testing/fakes";
import {
  CHARITY,
  fillForm,
  findWindow,
  open,
  openForm,
  pay,
  PENDING,
  RECORDED,
  report,
  sentTo,
} from "../testing/page";

const CREATE = "helcim-create-checkout";
const CONFIRM = "helcim-confirm-payment";
const PAID: [string, unknown] = [
  "SUCCESS",
  { data: { data: { transactionId: 987 }, hash: "x" } },
];

describe("CheckoutPage", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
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

  it("shows what is missing and starts no payment", async () => {
    const requests = fakeBackend({ charity_profiles: [CHARITY] });
    await openForm();
    pay();
    expect(screen.getByText("Enter your full name.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Full name"));
    expect(sentTo(requests, CREATE)).toHaveLength(0);
  });

  it("starts a new payment after a declined card", async () => {
    const requests = fakeBackend({
      charity_profiles: [CHARITY],
      [CREATE]: [orderReply("A"), orderReply("B")],
      [CONFIRM]: [RECORDED],
    });
    await openForm();
    fillForm();
    pay();
    expect((await findWindow()).src).toContain("/helcim-pay/payment-A?");
    await report("A", ["ABORTED", "Declined"]);
    expect(
      await screen.findByText(/was declined.*You have not been charged/),
    ).toBeTruthy();
    expect(sentTo(requests, CONFIRM)).toHaveLength(0);

    pay();
    expect((await findWindow()).src).toContain("/helcim-pay/payment-B?");
    // Helcim's window also reports that it closes.
    await report("B", PAID, ["HIDE"]);
    expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
    expect(sentTo(requests, CREATE)[0].body).toEqual({
      giftMinor: 2500,
      currency: "USD",
      coverFees: false,
      givingType: "direct",
      charityId: CHARITY_ID,
      donor: { name: "Ana Donor", email: "ana@example.com" },
      art9Consent: { version: "art9-donation-v1", locale: "en" },
    });
    expect(sentTo(requests, CONFIRM).map(({ body }) => body)).toEqual([
      { checkoutToken: "token-B", transactionId: "987" },
    ]);
    expect(window.location.search).toBe("?order=B");
    expect(findOrder("B")?.transactionId).toBe("987");
  });

  it("sends a fund gift with the Foundation as the recipient", async () => {
    const requests = fakeBackend({
      portfolio_funds: [{ body: [{ name: "Green Fund" }] }],
      [CREATE]: [orderReply("A")],
    });
    await openForm(
      `/checkout?fund=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
    );
    expect(
      screen.getAllByText(/Give Protocol Foundation \(Green Fund\)/).length,
    ).toBeGreaterThan(0);
    fillForm();
    pay();
    await findWindow();
    const [{ body }] = sentTo(requests, CREATE);
    expect(body).toMatchObject({ givingType: "cef", fundId: CHARITY_ID });
    expect(body).not.toHaveProperty("charityId");
  });

  it("returns to the form when the donor closes the window", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      [CREATE]: [orderReply("A")],
      [CONFIRM]: [PENDING],
    });
    await openForm();
    fillForm();
    pay();
    await findWindow();
    fireEvent.click(screen.getByRole("button", { name: "Cancel and go back" }));
    expect(await screen.findByText(/was cancelled/)).toBeTruthy();
    // The donor may have closed it just after paying.
    expect(document.body.textContent).not.toMatch(/not been charged/);
    expect(screen.queryByTitle("Card payment")).toBeNull();
  });

  it("shows a payment that was recorded before the window closed", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      [CREATE]: [orderReply("A")],
      [CONFIRM]: [RECORDED],
    });
    await openForm();
    fillForm();
    pay();
    await findWindow();
    await report("A", ["HIDE"]);
    expect(await screen.findByText(/payment of \$25\.00/)).toBeTruthy();
  });

  it("stops when the server's total is not the one shown", async () => {
    fakeBackend({
      charity_profiles: [CHARITY],
      [CREATE]: [orderReply("A", 2600)],
    });
    await openForm();
    fillForm();
    pay();
    expect(await screen.findByText(/couldn't start the payment/)).toBeTruthy();
    expect(screen.queryByTitle("Card payment")).toBeNull();
  });

  it("treats a monthly link as a one-time gift", async () => {
    fakeBackend({ charity_profiles: [CHARITY] });
    await openForm(`/checkout?charity=${CHARITY_ID}&frequency=monthly`);
    expect(document.body.textContent).not.toMatch(/monthly/i);
  });
});

describe("Reloading the outcome", () => {
  beforeEach(() => {
    localStorage.clear();
    initCheckoutI18n();
  });

  it("asks again about a payment from this browser", async () => {
    const requests = fakeBackend({ [CONFIRM]: [RECORDED] });
    storeOrder(storedOrder);
    open("/checkout/return?order=GP-1");
    expect(await screen.findByText(/\$25\.00 for Green Earth/)).toBeTruthy();
    expect(requests[0].body).toEqual({
      checkoutToken: "token-1",
      transactionId: "987",
    });
  });

  it("does not claim that an unknown payment was not charged", () => {
    open("/checkout/return?order=OTHER");
    expect(screen.getByRole("status").textContent).toMatch(/no record/);
    expect(document.body.textContent).not.toMatch(/not been charged/);
  });

  it("forgets old payments", () => {
    const expiresAt = new Date(0).toISOString();
    storeOrder({ ...storedOrder, orderId: "OLD", expiresAt });
    expect(findOrder("OLD")).toBeUndefined();
  });
});
