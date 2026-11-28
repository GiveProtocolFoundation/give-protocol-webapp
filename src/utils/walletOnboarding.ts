import type { WalletOnboardingStatus } from "@/types/charityWallet";

/**
 * Valid onboarding-status transitions for a charity wallet.
 * The lifecycle is strictly forward: a wallet is collected (pending), a test
 * transaction is dispatched and then confirmed on-chain, and finally the wallet
 * is marked official for ongoing donations. No backward or skipping steps.
 */
const VALID_TRANSITIONS: Record<
  WalletOnboardingStatus,
  readonly WalletOnboardingStatus[]
> = {
  pending: ["test_transaction_sent"],
  test_transaction_sent: ["test_transaction_confirmed"],
  test_transaction_confirmed: ["official"],
  official: [],
};

/**
 * Whether a wallet may move from `current` to `next` onboarding status.
 * @param current - The wallet's current onboarding status.
 * @param next - The candidate next onboarding status.
 * @returns True if the transition is allowed.
 */
export function canTransitionOnboardingStatus(
  current: WalletOnboardingStatus,
  next: WalletOnboardingStatus,
): boolean {
  const allowed = VALID_TRANSITIONS[current] ?? [];
  return allowed.includes(next);
}
