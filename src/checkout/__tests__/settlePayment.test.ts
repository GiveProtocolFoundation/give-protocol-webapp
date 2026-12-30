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

  it("sends the token and the transaction, and reports a recorded gift", async () => {
    const requests = fakeBackend({ "helcim-confirm-payment": [recorded] });
    expect(await settle()).toEqual({
      status: "recorded",
      totalMinor: 2606,
      currency: "USD",
    });
    expect(requests.map((request) => request.body)).toEqual([
      { checkoutToken: "token-1", transactionId: "987" },
    ]);
  });

  it("asks again after a lost answer, an error and a pending payment", async () => {
    const requests = fakeBackend({
      "helcim-confirm-payment": [
        new Error("offline"),
        { status: 409, body: { error: "This payment is being processed" } },
        pending,
        recorded,
      ],
    });
    expect((await settle()).status).toBe("recorded");
    expect(requests).toHaveLength(4);
  });

  it.each([400, 403, 409, 410, 429, 500, 502])(
    "never says that nothing was charged after error %i",
    async (status) => {
      fakeBackend({
        "helcim-confirm-payment": [{ status, body: { error: "Error" } }],
      });
      expect(await settle()).toEqual({ status: "pending" });
    },
  );

  it("reports a declined payment once", async () => {
    const requests = fakeBackend({
      "helcim-confirm-payment": [
        { body: { status: "failed", reason: "declined" } },
      ],
    });
    expect(await settle()).toEqual({ status: "failed" });
    expect(requests).toHaveLength(1);
  });
});
