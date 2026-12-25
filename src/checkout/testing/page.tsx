import { expect, jest } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CheckoutPage } from "../CheckoutPage";
import type { PayPalNamespace } from "../paypal/types";
import { CHARITY_ID, config, type FakeRequest, type FakeSdk } from "./fakes";

/** A gift that was charged and recorded */
export const RECORDED = {
  body: { status: "recorded", totalMinor: 2500, currency: "USD" },
};
/** A gift that was not charged */
export const DECLINED = { body: { status: "failed", reason: "declined" } };
/** The charity of every test gift */
export const CHARITY = { body: [{ name: "Green Earth" }] };

/** The SDK is loaded once per page, so all tests share this object */
let currentSdk: FakeSdk;
const namespace: PayPalNamespace = {
  createInstance: () => Promise.resolve(currentSdk.sdk),
};

/**
 * Open the page at an address
 * @param path - Path and query
 */
export function open(path: string): void {
  window.history.replaceState(null, "", path);
  render(<CheckoutPage config={config} />);
}

/** Report every added script as loaded, because jsdom loads none */
export function fakeScripts(): void {
  /** Report a script as loaded */
  const append = <Added extends Node>(node: Added): Added => {
    setTimeout(() => node.dispatchEvent(new Event("load")));
    return node;
  };
  jest.spyOn(document.head, "appendChild").mockImplementation(append);
}

/**
 * Open the form for a $25 gift with a fake PayPal SDK
 * @param paypal - The fake
 * @param path - Path and query of the gift
 */
export async function openForm(
  paypal: FakeSdk,
  path = `/checkout?charity=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
): Promise<void> {
  currentSdk = paypal;
  window.paypal = namespace;
  fakeScripts();
  open(path);
  await screen.findByText(/one-time payment/);
  await waitFor(() =>
    expect(screen.queryByText("Loading the payment options…")).toBeNull(),
  );
}

/** Fill in everything except the card */
export function fillForm(): void {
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

/**
 * Requests to one function
 * @param requests - All requests
 * @param path - Name of the function
 * @returns Matching requests
 */
export function sentTo(requests: FakeRequest[], path: string): FakeRequest[] {
  return requests.filter((request) => request.path === path);
}
