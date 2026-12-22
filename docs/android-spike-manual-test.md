# Android Capacitor spike: real-phone test checklist

Tracking issue: GiveProtocolFoundation/foundation-ops#103. Branch: `spike/capacitor-android`.

The spike answers one question: do the five round trips the app depends on work from inside an
Android app? Run this on a physical Android phone with USB debugging. An emulator can show that the
shell boots, but wallet apps, App Links and passkeys need a real phone, so emulator results do not
count as a pass here. Record each result as pass, fail or not run, with the date and notes
(error text, `chrome://inspect` console output, transaction hash).

## 0. Setup

### Computer

- [ ] Node 24, JDK 21, Android Studio 2026.1.4+ with SDK platform 37 (see `docs/android-capacitor.md`).
- [ ] `cp .env.android.example .env.android` and set `VITE_WALLETCONNECT_PROJECT_ID`.
      `.env` holds the usual Supabase and testnet contract variables.
- [ ] `npm ci && npm run build:android && (cd android && ./gradlew assembleDebug)`.

### Phone

- [ ] Developer options and USB debugging on; `adb devices` lists the phone.
- [ ] Wallet apps installed and funded on the testnets: MetaMask, Coinbase Wallet, and one more
      WalletConnect wallet (for example Rainbow or Trust Wallet).
- [ ] Google Password Manager signed in (needed for passkeys).

### Install

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n io.giveprotocol.app/.MainActivity
```

Debug the WebView from Chrome on the computer: `chrome://inspect/#devices`, then "inspect" under
io.giveprotocol.app. Keep the console open during every round trip.

### Signing fingerprint in assetlinks.json

App Links and passkeys only work once `https://giveprotocol.io/.well-known/assetlinks.json` names
the certificate that signed the installed APK.

```bash
scripts/android-cert-fingerprint.sh            # debug keystore, prints AA:BB:...
scripts/android-apk-key-hash.sh                # prints android:apk-key-hash:...
```

- [ ] Put the fingerprint in place of `REPLACE_WITH_SIGNING_CERT_SHA256` in
      `public/.well-known/assetlinks.json` (a list: the debug fingerprint now, the Play App
      Signing fingerprint later). Android only reads the file on giveprotocol.io itself, so the
      change has to be deployed to production; a deploy preview domain does not count.
- [ ] `curl -sI https://giveprotocol.io/.well-known/assetlinks.json` returns 200 and
      `content-type: application/json`, with no redirect.
- [ ] Google's checker agrees:
      `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://giveprotocol.io&relation=delegate_permission/common.handle_all_urls`

### Verify App Links

```bash
adb shell pm verify-app-links --re-verify io.giveprotocol.app
adb shell pm get-app-links io.giveprotocol.app     # giveprotocol.io: verified
```

If verification cannot pass yet (fingerprint not deployed), the developer override lets the
round trips still be tested; record that it was used:

```bash
adb shell pm set-app-links --package io.giveprotocol.app 2 giveprotocol.io
```

### Server values for passkeys (set by hand; not part of the PR)

- [ ] Supabase Edge Function secret
      `PASSKEY_ALLOWED_ORIGINS=https://giveprotocol.io,android:apk-key-hash:<output of scripts/android-apk-key-hash.sh>`
- [ ] `passkey-register-verify` and `passkey-login-verify` deployed from this branch through the
      reviewed `Edge functions deploy` workflow. Until both steps are done, native passkeys fail
      with an origin mismatch, and the website is unaffected.

## 1. WalletConnect: connect, sign, send, return

For each wallet, on Base Sepolia (Avalanche Fuji if time allows):

> Optimism Sepolia is skipped for now: no Optimism Sepolia deployment record exists in the
> contracts repo, so its `VITE_OPTIMISM_SEPOLIA_*` addresses are blank in the app's env. Add it to
> this checklist once that deployment exists (open item, 2026-12-15).

- [ ] Connect: Connect, pick the network, pick WalletConnect. The Reown picker lists wallets.
      Tapping a wallet opens the wallet app, not a page inside the Give Protocol app.
- [ ] The wallet shows "Give Protocol", giveprotocol.io and the icon. Note any domain warning
      (Verify API: the page origin is https://localhost, the metadata says giveprotocol.io).
- [ ] Approve. The phone returns to the Give Protocol app by itself (redirect
      `giveprotocol://wc`); note if you had to switch back by hand. The app shows the address.
- [ ] Sign: wallet sign-in on /auth (personal_sign). The wallet opens, sign, return, signed in.
- [ ] Send: a testnet donation. Approve in the wallet, return, the app shows the transaction hash.
- [ ] Background: while the wallet is open, wait 30 s before approving. The app still receives it.
- [ ] Restart: swipe the app away and reopen it. The wallet is still connected (session restored).
- [ ] Wallet not installed: pick a wallet that is not installed. Note what happens (nothing, a
      store page, or an error).
- [ ] The "open in your wallet's browser" links do not appear in the wallet modal.

## 2. Supabase magic link and email confirmation

- [ ] Sign up with a new email in the app. Open the confirmation email on the same phone. The link
      (`https://giveprotocol.io/auth/callback?...`) opens the app, not the browser, and lands on
      the signed-in dashboard.
- [ ] Magic link / passwordless sign-in: same, the link opens the app and signs in.
- [ ] Password reset: the email link opens the app on the reset-password page.
- [ ] Cold start: close the app fully, then tap a fresh email link. The app starts and handles it
      once (no reload loop).
- [ ] Note the link's query: `token_hash=` (handled by AuthCallback) or `code=` (handled by a page
      reload so supabase-js reads it).

## 3. Passkeys through the native plugin

Needs the server values from setup.

- [ ] Signed in, register a passkey from settings. Android's passkey sheet appears (not a browser
      dialog). The passkey is listed afterwards.
- [ ] Sign out, sign in with the passkey. Signed in.
- [ ] Cancel the sheet: no error message is shown.
- [ ] If the plugin rejects with `DOMAIN_NOT_ASSOCIATED`, the assetlinks fingerprint or
      `get_login_creds` relation is wrong. If the server says "origin", check
      `PASSKEY_ALLOWED_ORIGINS`.
- [ ] Website check: a passkey made on https://giveprotocol.io still signs in on the website.

## 4. HelcimPay.js and PayPal in the app WebView

Use sandbox credentials. Do not change Helcim or PayPal settings for this test; record what fails.

- [ ] Open a charity, Donate, Card tab. The HelcimPay.js checkout appears inside the app (not in
      an external browser).
- [ ] Pay with a Helcim test card. The app shows success. In the console, the iframe messages arrive
      from `https://secure.helcim.app`.
- [ ] If checkout does not start, note the console error. Expected suspect: the `helcim-pay` edge
      function's CORS allowlist does not include `https://localhost`.
- [ ] PayPal sandbox: the PayPal flow renders in the app, the sandbox payment completes and the
      app shows success. Note whether PayPal opens an external browser and whether it returns.

## 5. Origins accepted by Supabase, Reown and Helcim

From the console during the runs above:

- [ ] Supabase REST/auth calls succeed from `https://localhost` (no CORS errors).
- [ ] Reown: no "origin not allowed" error from `api.web3modal.org` / `rpc.walletconnect.org`.
- [ ] Helcim edge functions (`helcim-pay`, `helcim-payment`): note any CORS rejection.
- [ ] Any CSP violation reported in the console (the meta CSP's `'self'` is `https://localhost`).

## 6. Shell basics

- [ ] The app boots to the home page; back button navigates within the app.
- [ ] `/governance`, `/scheduled-donations`, `/portfolio/...`, `/admin` are not reachable (they
      redirect home) and the Portfolio Funds tab is not shown on /browse.

## Results

| Round trip                                      | Wallet or browser       | Chain            | Pass / fail | Notes                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ----------------------- | ---------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. WalletConnect connect + return               | MetaMask                | Base Sepolia     | Pass        | 2026-12-19, Android phone, debug APK e82ee76. Connected, network switched to the picked chain. Return to the app was not timed separately.                                                                                                                                                                                                                                                                                   |
| 1. WalletConnect sign                           | MetaMask                | Base Sepolia     |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. WalletConnect send tx                        | MetaMask                | Base Sepolia     | Pass        | 2026-12-19, test self-send of 0.00001 ETH (test-only button, Android build). Status showed Confirmed; no pull-back loop. A donation to a charity was not tested: no seed charity has a real wallet.                                                                                                                                                                                                                          |
| 1. WalletConnect connect/sign/send              | MetaMask                | Optimism Sepolia |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. WalletConnect connect/sign/send              | Coinbase Wallet         | Base Sepolia     |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. WalletConnect connect/sign/send              | Coinbase Wallet         | Optimism Sepolia |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. WalletConnect connect/sign/send              | Third wallet:           | Base Sepolia     |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. WalletConnect connect/sign/send              | Third wallet:           | Optimism Sepolia |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 1. Session survives background / restart        |                         |                  |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2. Email confirmation return                    | Gmail app /             | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2. Magic link return                            |                         | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2. Password reset return                        |                         | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 3. Passkey register                             | Google Password Manager | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 3. Passkey sign-in                              | Google Password Manager | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 4. HelcimPay.js sandbox                         | WebView                 | n/a              | Fail        | 2026-12-19, phone, debug APK. Card form shows (minimum $5). Donating $5 gives "Failed to fetch": `https://localhost` is not in `DEFAULT_ALLOWED_ORIGINS` of `supabase/functions/_shared/cors.ts`, so the browser blocks the call to the Helcim functions. Not changed here (out of scope). Fix: add `https://localhost` (or the Foundation hostname chosen for Phase 3) to the `ALLOWED_ORIGINS` secret or the default list. |
| 4. PayPal sandbox                               | WebView                 | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5. Origins accepted (Supabase / Reown / Helcim) |                         |                  | Partial     | Supabase and Reown: WalletConnect connect worked from the shell origin. Helcim: rejected, see row 4.                                                                                                                                                                                                                                                                                                                         |
| App Links verified (`get-app-links`)            |                         | n/a              |             |                                                                                                                                                                                                                                                                                                                                                                                                                              |

Tester: **\_\_** Date: **\_\_** Phone and Android version: **\_\_** WebView version: **\_\_**
