import { describe, it, expect } from "@jest/globals";
import { canTransitionOnboardingStatus } from "./walletOnboarding";

describe("canTransitionOnboardingStatus", () => {
  it("allows the forward lifecycle", () => {
    expect(
      canTransitionOnboardingStatus("pending", "test_transaction_sent"),
    ).toBe(true);
    expect(
      canTransitionOnboardingStatus(
        "test_transaction_sent",
        "test_transaction_confirmed",
      ),
    ).toBe(true);
    expect(
      canTransitionOnboardingStatus("test_transaction_confirmed", "official"),
    ).toBe(true);
  });

  it("rejects skipped, backward, and self transitions", () => {
    expect(canTransitionOnboardingStatus("pending", "official")).toBe(false);
    expect(
      canTransitionOnboardingStatus("test_transaction_sent", "pending"),
    ).toBe(false);
    expect(
      canTransitionOnboardingStatus("official", "test_transaction_confirmed"),
    ).toBe(false);
    expect(canTransitionOnboardingStatus("official", "official")).toBe(false);
    expect(canTransitionOnboardingStatus("pending", "pending")).toBe(false);
  });
});
