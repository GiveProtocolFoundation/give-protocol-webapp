# Phase 1A mobile web — divergence report

Tracking issue: GiveProtocolFoundation/foundation-ops#102. Requirements: MVP-DON-02, MVP-DON-04,
MVP-SEC-04, MVP-SEC-06.

Status: **reported, not resolved** — this file exists to satisfy the Phase 1A gate, which requires
the work to be "Delivered as a draft PR that reports any divergence from MVP spec v0.9 or PPA v3.1
without resolving it." Nothing below is fixed by the Phase 1A webapp changes; each item is recorded
and left open, with a pointer to where it is already tracked.

## References

- **MVP Specification v0.9 (2026-10-25)** — the authoritative reference for Phase 1A. Local copy:
  [`../../Give Protocol MVP Specification v0.9.txt`](../../Give%20Protocol%20MVP%20Specification%20v0.9.txt);
  source: https://docs.google.com/document/d/1SfcuTyqqS-OIHfdG4dEaBwQFbd05Zfd9WTq7w4givZI/edit.
- **PPA v3.1** — the spec folds the Platform Participation Agreement in at **v3.1** (spec §2.1 "PPA"
  and §11: "PPA v3.1 Section 18.2 incorporates policies…"). So the issue text's "PPA v3.1" is
  correct. foundation-ops#30's "PPA v1.1 is the standard" is **stale** relative to this spec and
  should be corrected there, but it does not change any observation below.

Requirement text used for the fee and chain rows (spec v0.9):

- **MVP-DON-02** (§4.2): "the charity wallet receives gross minus 0.5% and the fee wallet receives
  0.5% in one transaction; the transaction hash is shown to the donor; the DonationProcessed event is
  emitted and indexed." Acceptance is **per chain, on testnet and mainnet**.
- **MVP-OPS-03** (§4.3): "0.5% on direct and cause donations, crypto and fiat (confirmed)."
- **§5 Chains**: launch set = Base, Arbitrum, Polygon, Avalanche, Ethereum, Optimism; "All six must
  pass acceptance before launch. There is no staged launch." "Each launch chain requires:
  DirectDonation deployed with its token configuration, fee wallet, caps, and roles set; … MVP-DON-02
  accepted on testnet and on mainnet."
- **MVP-SEC-04** (§7): "the interface requests exact-amount token approvals, not unlimited ones" and
  "DirectDonation is deployed non-upgradeable."

## Reported divergences (spec / PPA)

| #   | Spec / PPA reference                                                           | Expected                                                                | Observed (Phase 1A)                                                                                                                                                                                                                                                                                                                                                                                                                    | Impact on the gate                                                                                                                   | Cross-ref                                                |
| --- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| D1  | MVP-DON-02, MVP-OPS-03, PPA v3.1 §10.1                                         | Platform fee **0.5%** (50 bps)                                          | The only live testnet donation contract, the Base Sepolia proxy `0x1921484aE8954A693a08D649E192380B981BFeB0`, returns `platformFeeRate() = 100` (**1%**). The 50 bps implementation exists only in the standalone `DonationV3` proof instance `0x7C46318928A223242a6569B074A3e5866A952649` (`deployments/mvp-sec-05-baseSepolia-proof.json`), which is not wired into `deployments/addresses.json` or the app env.                     | The checklist row "charity received 99.5% / fee wallet received 0.5%" **will fail** against the currently deployed testnet contract. | `AUDIT_FINDINGS.md` D4 / GP-37; GIV-1061                 |
| D2  | §5 (six-chain launch set), MVP-DON-02 (acceptance "on testnet and on mainnet") | Phone-browser donations verifiable on the testnet of every launch chain | `deployments/addresses.json` has contracts only for `baseSepolia`; `optimismSepolia` is empty and there is no `avalancheFuji` / `polygonAmoy` / `ethereumSepolia` / `arbitrumSepolia` entry. The webapp testnet picker (`TESTNET_EVM_CHAIN_IDS` in [`src/config/chains/evm.ts`](../src/config/chains/evm.ts)) still lists Base Sepolia, Optimism Sepolia and Avalanche Fuji, so a tester can select a chain with no deployed contract. | The gate cannot be run "on all launch chains" today; only Base Sepolia is runnable.                                                  | `AUDIT_FINDINGS.md` D12 / GP-76; foundation-ops #32, #54 |

## Related divergence already tracked outside Phase 1A

Recorded here so the gate record is complete, but not introduced by the Phase 1A webapp work:

- **Non-upgradeable DirectDonation (MVP-SEC-04)** — the spec requires a non-upgradeable
  `DirectDonation`, but the live testnet/mainnet donation contract is a UUPS `DurationDonation`
  proxy. This means the Phase 1A run exercises an upgradeable proxy, not the non-upgradeable V2 the
  spec describes. Tracked in contracts `AUDIT_FINDINGS.md` D1 / GP-26; do not resolve here.
- **MVP-DON-04 on-chain cause designation is still `[VERIFY:]`** in the spec §4.2 ("how a
  cause-designated crypto donation is expressed on-chain … must be settled before the audit freeze").
  The Phase 1A follow-ups #718 / #721 change the donor's cause/network display but do not settle the
  on-chain program-identifier question; that stays open with MVP-SEC-01.

## Scope notes (not spec divergences, recorded for completeness)

These were already disclosed in PR #711 or the follow-up PRs and do not claim spec compliance one way
or the other. They are repeated here so the gate record is self-contained.

- **Relative-path in-app navigation** — `useUnifiedAuth`, `useWalletAuthSync`, and `AuthContext` use
  relative paths for in-app auth navigation instead of the platform-aware base URL (which would
  navigate the app shell out to the website). Deviation from the Phase 1A prompt, not from spec.
- **Extra auth-redirect call sites** — the base-URL redirect was also applied to `AuthContext.tsx`
  (Google/Apple OAuth, reset password, sign-up) and `utils/auth.ts`, beyond the prompt's list of
  `useUnifiedAuth`, `useAuthActions`, `CharityClaimForm`.
- **Vendor chunking side effect** — leaving dynamically-imported dependencies out of the eager
  `vendor` chunk also moved Safe and Ledger code out of the eager chunk (vendor 2.88 MB → 2.10 MB).
- **Two WalletConnect cores in the lazy chunk** — AppKit 1.8.x pins `@walletconnect/universal-provider`
  2.23.7 while `@walletconnect/ethereum-provider` uses 2.26.1.
- **Donation-flow additions beyond the prompt** — #718 added an ETH-for-WETH wrap step and a funded-
  network suggestion; #721 added a network-switch prompt. These extend the donor flow; confirm
  whether they fall inside the issue's "no payment-logic changes" carve-out.

## What the gate still needs (nothing here is fixed by code in this PR set)

1. **Fee (D1):** point the Phase 1A test deploy at a 50 bps contract (the `DonationV3` proof
   instance or an upgraded Base Sepolia proxy with `setPlatformFee(50)` through the 72 h timelock),
   and record the exact `VITE_BASE_SEPOLIA_DONATION_ADDRESS` used — otherwise the 99.5 % / 0.5 %
   checklist row cannot pass.
2. **Testnet coverage (D2):** either land foundation-ops#32 (deploy V2 + registry to all six
   testnets) so the gate can run on every chain, or explicitly narrow the #102 gate to Base Sepolia
   and record the narrowing here as an accepted scope change.

## Open items already tracked elsewhere

- Foundation-ops **#32** — Deploy CharityRegistry and V2 to testnets on all six chains.
- Foundation-ops **#54** — Acceptance test donations on all six testnets.
- **GIV-1061** — `platformFeeRate` is 100 bps on-chain; MVP-DON-02 requires 0.5 %.
- Contracts `AUDIT_FINDINGS.md` — D1 (non-upgradeable), D4 (fee), D12 (Supported Networks), GP-26, GP-37, GP-76.
- Spec v0.9 open item — MVP-DON-04 on-chain cause designation `[VERIFY:]`, with MVP-SEC-01 (audit freeze).
