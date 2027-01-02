import { act, fireEvent, render, screen } from "@testing-library/react";
import { CheckoutPage } from "../CheckoutPage";
import { HELCIM_ORIGIN } from "../helcimPay";
import { CHARITY_ID, config, type FakeRequest } from "./fakes";

/** A gift that was charged and recorded */
export const RECORDED = {
  body: { status: "recorded", totalMinor: 2500, currency: "USD" },
};
/** A payment that is not known yet */
export const PENDING = { body: { status: "pending" } };
/** The charity of every test gift */
export const CHARITY = { body: [{ name: "Green Earth" }] };

/**
 * Open the page at an address
 * @param path - Path and query
 */
export function open(path: string): void {
  window.history.replaceState(null, "", path);
  render(<CheckoutPage config={config} />);
}

/**
 * Open the form for a $25 gift
 * @param path - Path and query of the gift
 */
export async function openForm(
  path = `/checkout?charity=${CHARITY_ID}&amount=25&currency=USD&fees=0`,
): Promise<void> {
  open(path);
  await screen.findByText(/one-time payment/);
}

/** Fill in the form */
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
  fireEvent.click(screen.getByLabelText(/agree to the Terms/));
}

/** Press the pay button */
export function pay(): void {
  fireEvent.click(screen.getByRole("button", { name: /by card/ }));
}

/**
 * Wait for Helcim's payment window
 * @returns The frame
 */
export async function findWindow(): Promise<HTMLIFrameElement> {
  return await screen.findByTitle<HTMLIFrameElement>("Card payment");
}

/**
 * Send messages as Helcim's payment window does
 * @param orderId - Our number for the payment
 * @param messages - Status, and content of each message
 */
export async function report(
  orderId: string,
  ...messages: Array<[string, unknown?]>
): Promise<void> {
  /** Send all messages before React can react to the first */
  const send = async (): Promise<void> => {
    for (const [eventStatus, eventMessage] of messages) {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: HELCIM_ORIGIN,
          data: {
            eventName: `helcim-pay-js-payment-${orderId}`,
            eventStatus,
            eventMessage,
          },
        }),
      );
    }
    await Promise.resolve();
  };
  await act(send);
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
