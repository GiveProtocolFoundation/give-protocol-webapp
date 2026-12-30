# Phase 1A mobile web: manual test checklist

Tracking issue: GiveProtocolFoundation/foundation-ops#102. Requirements: MVP-DON-02, MVP-DON-04, MVP-SEC-04, MVP-SEC-06.

This is the Phase 1A gate. Run it on a real phone browser against a deploy preview that has
`VITE_WALLETCONNECT_PROJECT_ID` set and testnet contract addresses configured. Record each result
(pass, fail, or not run) with the date, the tester, and a transaction hash where there is one.

Divergences from MVP spec v0.9 / PPA v3.1 are tracked in
[`mobile-web-phase-1a-divergence-report.md`](mobile-web-phase-1a-divergence-report.md) and are
recorded there, not resolved here.

## Setup

- [ ] The deploy preview's domain is on the Reown Cloud project's allowed-domains list.
- [ ] Test phones: one iPhone (Safari) and one Android phone (Chrome).
- [ ] Wallet apps installed on both: MetaMask, Coinbase Wallet, and one other WalletConnect wallet
      (for example Rainbow or Trust Wallet).
- [ ] Each wallet is funded on the testnets below, with test tokens from the token allowlist.
- [ ] Test donations go to the Foundation's test wallet, not to placeholder addresses.

## 1. Connect through WalletConnect

For each wallet, on each phone:

| Wallet          | iOS Safari | Android Chrome |
| --------------- | ---------- | -------------- |
| MetaMask        |            |                |
| Coinbase Wallet |            |                |
| Third wallet    |            |                |

- [ ] Tap Connect, pick a network, then pick WalletConnect. It is listed first when no browser
      wallet is present.
- [ ] The wallet picker opens. Picking a wallet opens its app.
- [ ] Approve in the wallet, then switch back to the browser. The site shows the connected
      address, and the session is still there after switching apps.
- [ ] Disconnect from the account menu. The session also disappears from the wallet app's list
      of connected sites.
- [ ] Fallback: the "Open this page in your wallet's browser" links (MetaMask, Coinbase Wallet)
      open the same page inside that wallet's own browser.

## 2. Crypto donations on each testnet (MVP-DON-02, MVP-DON-04)

For each network, make one unrestricted donation and one donation to a cause.

| Network | Unrestricted tx hash | Cause tx hash | Charity received 99.5% | Fee wallet received 0.5% | One transaction |
| ------- | -------------------- | ------------- | ---------------------- | ------------------------ | --------------- |
|         |                      |               |                        |                          |                 |

- [ ] The donor sees the transaction hash after confirming.
- [ ] The charity wallet receives the gross amount minus 0.5%, and the fee wallet receives 0.5%,
      in the same transaction.
- [ ] Switching network from the site prompts the wallet to switch. If the wallet refuses, the site
      shows a clear message and does not continue.

Note: `src/config/chains/evm.ts` currently lists three testnets (Base Sepolia, Optimism Sepolia,
Avalanche Fuji). Record which networks this checklist covered.

## 3. Wallet sign-in and wallet linking

- [ ] On /auth, choose Wallet, connect through WalletConnect, and sign the message in the wallet
      app. You are signed in.
- [ ] Signed in with email, link a wallet through WalletConnect from the dashboard. The wallet
      shows as linked.

## 4. Exact-amount approvals (MVP-SEC-04)

- [ ] For a token donation, the approval the wallet shows is for exactly the donation amount, never
      "unlimited".
- [ ] With a wallet that cannot batch calls, the site asks for the approval and then the donation
      as two steps, and both succeed.

## 5. Desktop is unchanged

- [ ] With MetaMask (extension) on desktop Chrome, connecting, donating and wallet sign-in work as
      before.
- [ ] Ledger over USB still connects.
- [ ] Inside the Safe app, Safe still connects.
- [ ] On desktop, WalletConnect shows a QR code that a phone wallet can scan.

## 6. Phone layouts

At 375 px and 414 px wide (portrait), on each route below: there is no horizontal scroll, every
tap target is easy to hit, modals fit the screen with the main button reachable, and tapping a
field does not zoom the page.

- [ ] `/`, `/browse`, `/charity/:ein`, `/causes/:id`
- [ ] `/opportunities`, `/opportunities/:id`
- [ ] `/give-dashboard`, `/contributions`
- [ ] `/auth`, `/auth/signup`, `/auth/charity`, `/login`, `/auth/reset-password`
- [ ] `/charity-portal`: volunteer applications (accept and reject) and hours verification
- [ ] Donation modal, crypto and card tabs. The card tab opens `/checkout`, and Helcim's payment window fits.
- [ ] Wallet modal, navigation bar and mobile menu, settings menu, consent banner

## 7. Results recording

Fill one row per run. Every section above (1–6) must be signed off here with a result and evidence
before the gate is met. A transaction hash is required wherever the section says "where there is
one". Anything that fails the spec/PPA expectation is a divergence: do not change the expected value
here — record the divergence in `mobile-web-phase-1a-divergence-report.md` and mark the "Divergence"
column.

### Run metadata

| Field                               | Value                              |
| ----------------------------------- | ---------------------------------- |
| Date (UTC)                          |                                    |
| Tester                              |                                    |
| Build / deploy URL                  |                                    |
| Reown Cloud project id              | `7afb1577c83fc9df1339bb66b14573df` |
| Testnet DONATION contract address   |                                    |
| Testnet token allowlist (symbols)   |                                    |
| Testnet charity (cause) wallet used |                                    |
| Chains covered                      |                                    |
| Devices                             |                                    |
| Wallets + versions                  |                                    |

### Section sign-off

| Section                                      | Result (pass / fail / not run) | Evidence (tx hash, screenshot, notes) | Divergence flagged? |
| -------------------------------------------- | ------------------------------ | ------------------------------------- | ------------------- |
| 1. Connect through WalletConnect             |                                |                                       |                     |
| 2. Crypto donations (MVP-DON-02, MVP-DON-04) |                                |                                       |                     |
| 3. Wallet sign-in and wallet linking         |                                |                                       |                     |
| 4. Exact-amount approvals (MVP-SEC-04)       |                                |                                       |                     |
| 5. Desktop is unchanged                      |                                |                                       |                     |
| 6. Phone layouts                             |                                |                                       |                     |

### Donation transaction log

One row per chain that was actually run.

| Chain            | Unrestricted tx hash | Cause tx hash | Charity 99.5% / fee 0.5% observed? | One transaction (no two-step)? |
| ---------------- | -------------------- | ------------- | ---------------------------------- | ------------------------------ |
| Base Sepolia     |                      |               |                                    |                                |
| Optimism Sepolia |                      |               |                                    |                                |
| Avalanche Fuji   |                      |               |                                    |                                |

### Overall

- [ ] Every runnable section above is pass on every chain listed under "Chains covered".
- [ ] All divergences are recorded in `mobile-web-phase-1a-divergence-report.md` (reported, not resolved).
- [ ] Tester, date, devices, wallets and transaction hashes are recorded for every run.

**Gate result:** PASS / PASS-WITH-DIVERGENCES / FAIL (delete as appropriate)
