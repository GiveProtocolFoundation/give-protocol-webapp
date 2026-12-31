/**
 * How long a payout wallet waits before it takes effect (PPA section 4.3).
 *
 * A change gets 10 days so that the letter mailed to the Address of Record can
 * arrive while the change can still be cancelled. A charity's first wallet
 * redirects nothing, so it waits 72 hours and no letter is sent.
 * @module _shared/wallet-hold
 */

const HOUR_MS = 60 * 60 * 1000;

export const FIRST_WALLET_HOLD_MS = 72 * HOUR_MS;
export const WALLET_CHANGE_HOLD_MS = 10 * 24 * HOUR_MS;
