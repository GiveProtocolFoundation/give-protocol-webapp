import { describe, expect, it } from "@jest/globals";
import { HELCIM_ORIGIN, paymentUrl, readHelcimMessage } from "../helcimPay";

const PAID = { data: { data: { transactionId: 987 }, hash: "x" } };

/**
 * Read one message of the window for token "abc"
 * @param eventStatus - Status
 * @param eventMessage - Content
 * @param changes - Parts of the event that differ
 * @returns What the page understands
 */
function read(
  eventStatus: string,
  eventMessage: unknown = "",
  { origin = HELCIM_ORIGIN, token = "abc" } = {},
) {
  const data = {
    eventName: `helcim-pay-js-${token}`,
    eventStatus,
    eventMessage,
  };
  return readHelcimMessage({ origin, data }, "abc");
}

describe("readHelcimMessage", () => {
  it.each([
    ["an object", PAID],
    ["text", JSON.stringify(PAID)],
    ["a flat object", { data: { transactionId: "987" } }],
  ])("reads the transaction from %s", (_name, message) => {
    expect(read("SUCCESS", message)).toEqual({
      status: "paid",
      transactionId: "987",
    });
  });

  it.each(["", "not json", "null", { data: { transactionId: "<b>" } }])(
    "still counts as paid when it cannot read %j",
    (message) => {
      expect(read("SUCCESS", message)).toEqual({
        status: "paid",
        transactionId: null,
      });
    },
  );

  it("reads a declined card and a closed window", () => {
    expect(read("ABORTED")).toEqual({ status: "declined" });
    expect(read("HIDE")).toEqual({ status: "closed" });
    expect(read("OTHER")).toBeNull();
  });

  it("ignores other sites and other payments", () => {
    expect(read("SUCCESS", PAID, { origin: "https://evil.test" })).toBeNull();
    expect(read("SUCCESS", PAID, { token: "other" })).toBeNull();
    expect(
      readHelcimMessage({ origin: HELCIM_ORIGIN, data: null }, "abc"),
    ).toBeNull();
  });
});

describe("paymentUrl", () => {
  it("names the token and our site", () => {
    expect(paymentUrl("a/b")).toBe(
      `https://secure.helcim.app/helcim-pay/a%2Fb?allowExit&origin=${encodeURIComponent(window.location.origin)}`,
    );
  });
});
