import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { settlePayment } from "../settlePayment";
import { config, fakeBackend, storedOrder } from "../testing/fakes";

const recorded = {
  body: { status: "recorded", totalMinor: 2606, currency: "USD" },
};
const pending = {
  body: { status: "pending", totalMinor: 2606, currency: "USD" },
};

/**
 * Settle a payment without waiting for real time
 * @returns The outcome
 */
async function settle(): ReturnType<typeof settlePayment> {
  const outcome = settlePayment(config, storedOrder);
  await jest.runAllTimersAsync();
  return outcome;
}

describe("settlePayment", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("sends the order and its token, and reports a recorded gift", async () => {
    const requests = fakeBackend({ "paypal-capture-order": [recorded] });
    expect(await settle()).toEqual({
      status: "recorded",
      totalMinor: 2606,
      currency: "USD",
      monthly: null,
    });
    expect(requests.map((request) => request.body)).toEqual([
      { orderId: "ORDER-1", checkoutToken: "token-1" },
    ]);
  });

  it("asks again after a lost answer, an error and a pending payment", async () => {
    const requests = fakeBackend({
      "paypal-capture-order": [
        new Error("offline"),
        { status: 409, body: { error: "This payment is being processed" } },
        pending,
        recorded,
      ],
    });
    expect((await settle()).status).toBe("recorded");
    expect(requests).toHaveLength(4);
  });

  it.each([400, 403, 409, 429, 500, 502])(
    "never says that nothing was charged after error %i",
    async (status) => {
      fakeBackend({
        "paypal-capture-order": [{ status, body: { error: "Error" } }],
      });
      expect(await settle()).toEqual({ status: "pending" });
    },
  );

  it.each([
    [{ body: { status: "failed", reason: "declined" } }, "declined"],
    [{ body: { status: "failed", reason: "ORDER_NOT_APPROVED" } }, "declined"],
    [
      { body: { status: "failed", reason: "authentication_failed" } },
      "authentication",
    ],
    [{ status: 410, body: { error: "Expired" } }, "expired"],
  ])("reports a certain failure once", async (reply, reason) => {
    const requests = fakeBackend({ "paypal-capture-order": [reply] });
    expect(await settle()).toEqual({ status: "failed", reason });
    expect(requests).toHaveLength(1);
  });
});
