# Fix plan: GP-47 (wallet sign-in replay) and GP-48 (client-chosen role)

Status: plan only, nothing implemented. Written 2026-11-29 from the committed migrations, edge functions and client code; the live database was not queried, so every statement about deployed state is marked [VERIFY:] until Step 0 is run. Finding numbers refer to `give-protocol-contracts/AUDIT_FINDINGS.md`.

## 1. What planning changed

GP-48 as written understates the problem. Choosing your own role is not confined to `wallet-auth`. Reading the 134 migrations shows three independent routes to the **admin** role, open to anyone who can create an account with an email address. That is now GP-79, rated Critical, and it has to be fixed before GP-47 or GP-48 mean anything.

| Route                        | Mechanism                                                                                                                                                                                                                                                                                                                                      | Source                                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A. Sign up as admin          | `handle_new_user_profile()` copies `raw_user_meta_data->>'type'` into `profiles.type` unfiltered, and `profiles_type_check` permits `'admin'`. A browser call to `supabase.auth.signUp({ options: { data: { type: 'admin' } } })` yields an admin profile.                                                                                     | `20261129000000_vetting_form_charity_request.sql:25-30`; baseline check constraint `20260908010000…:47` |
| B. Edit your own metadata    | `is_admin_user()` returns true when `auth.jwt()->'user_metadata'->>'type' = 'admin'`, and eight other functions and ten policies test the same claim inline. Any signed-in user can set it with `supabase.auth.updateUser({ data: { type: 'admin' } })`.                                                                                       | `20260525200000…:29`; inventory in 4.2                                                                  |
| C. Edit your own profile row | The newest own-row policies on `profiles` have no `FOR` clause, so Postgres treats them as `FOR ALL` with `USING (auth.uid() = user_id)`. No column grant or trigger protects `type`, `role` or `user_status`. `update profiles set type = 'admin'` on your own row passes, and `is_admin_user()` then succeeds through its profiles fallback. | `20250807144624_fix_rls_performance_batch.sql:22-24, 66-68`                                             |

What admin reaches, among other things: `admin_update_charity_verifications` (approve a charity, including one's own), `admin_swap_primary_wallet` (change a charity's primary payout wallet), `admin_update_user_status`, and the read-PII RPCs. Admin therefore links straight to payout redirection, the same end as GP-55 but with no email confirmation in the way.

Two more findings sit in the code this plan touches:

- **GP-80, `link-wallet` accepts any signature.** It checks that the signature recovers to the address and nothing else: no nonce, no wording, no time. Any message the victim's wallet has ever signed, many of which are public (governance votes, marketplace orders), links that wallet to the attacker's account. `wallet-auth` then resolves the wallet to the attacker's user, so the victim's next wallet sign-in lands in the attacker's account. Fixed in PR-2.
- **GP-81, `passkey-signup-init` creates confirmed accounts for any email.** It calls `admin.createUser` with `email_confirm: true` for whatever address is posted and returns a session, so anyone can open an account under someone else's email and attach their own passkey before the owner signs up. Not fixed in this plan; listed in section 7.

## 2. Order of work

1. **Step 0: verify live state and check for misuse.** Read-only, about an hour. If an unexpected admin exists, treat it as an incident before any code change.
2. **PR-1: authorization comes only from the server (GP-79, GP-48).** First, because it is reachable by anyone, needs no wallet, and turns every other control into decoration.
3. **PR-2: challenge-based wallet signatures (GP-47, GP-80).** Independent of PR-1 and can be built at the same time, but deploy it second so PR-1's role rules are in place for the accounts it creates.

Neither PR touches the wallet-designation flow, session minting (`generateLink` plus `verifyOtp`, GP-49), contracts, or payment functions.

## 3. Step 0: verify live state

Run against production, read-only. With your approval I can run these through the Supabase connector; otherwise use the SQL editor.

```sql
-- 0.1 Policies actually live on profiles (compare with section 1, route C)
select policyname, cmd, roles, qual, with_check
from pg_policies where schemaname = 'public' and tablename = 'profiles';

-- 0.2 Live definitions of the role functions
select pg_get_functiondef('public.is_admin_user()'::regprocedure);
select pg_get_functiondef('public.handle_new_user_profile()'::regprocedure);

-- 0.3 Column privileges on profiles for client roles
select grantee, privilege_type, column_name
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles'
  and grantee in ('anon','authenticated');

-- 0.4 Who is admin today, by each route
select p.user_id, u.email, p.type, p.role, p.user_status, p.created_at,
       u.raw_user_meta_data->>'type' as meta_type,
       u.raw_app_meta_data->>'type'  as app_type
from profiles p join auth.users u on u.id = p.user_id
where p.type = 'admin' or p.role = 'admin'
   or u.raw_user_meta_data->>'type' = 'admin'
   or u.raw_app_meta_data->>'type' = 'admin';

-- 0.5 Charity profiles with no claimed charity_profiles row (self-declared charities)
select p.id, u.email, p.created_at
from profiles p join auth.users u on u.id = p.user_id
where p.type = 'charity'
  and not exists (select 1 from charity_profiles cp where cp.claimed_by = p.user_id);

-- 0.6 Wallet accounts, for the session decision in PR-2
select count(*) from user_identities where primary_auth_method = 'wallet';
```

Also check in the dashboard: whether public sign-ups are enabled, whether email confirmation is required, and the JWT expiry. [VERIFY: all three]

**Reading the results.** Any row in 0.4 that is not you is an incident: revoke it, review `admin_audit_log`, `charity_status_audit`, `charity_verifications` and charity wallet history for its actions, and decide on disclosure before shipping PR-1. Rows in 0.5 are expected (charity sign-up legitimately sets `type = 'charity'` today) and feed decision D2.

## 4. PR-1: server-controlled authorization (GP-79, GP-48)

### 4.1 Design

- **One source of truth for role: `profiles.type`, writable only by the database owner and service role.** `is_admin_user()` becomes a profiles lookup only. Because it is `SECURITY DEFINER`, policies on `profiles` can call it without the recursion that `20260513000000` worked around. [DECISION D1: this, or move roles into `app_metadata` with a custom access-token hook. Recommended: `profiles.type`. It is already what roughly sixty policies read, and it needs no auth hook.]
- **`user_metadata` is never read for authorization**, in SQL or in the frontend route guard. It stays usable for display data.
- **`charity` is an account kind, not a capability.** [DECISION D2. (a) Sign-up may select `charity`, and capabilities that expose other people's data or act for an organisation (posting volunteer opportunities, reading applicants, confirming hours, designating wallets) require a server-set verified status. (b) Everyone starts as `donor` and becomes `charity` only when an admin approves verification. Recommended: (a). It keeps the vetting-form trigger and the onboarding screens working and matches PPA 2.2, where services become available "upon Verification". (b) is simpler to reason about but rewrites onboarding.]
- **No one becomes admin through any client path.** Admin is granted by a migration or by the service role, recorded in `admin_audit_log`.

### 4.2 Migration (one new file; existing migrations are not edited)

1. **`is_admin_user()`**: returns `exists (select 1 from profiles where user_id = auth.uid() and type = 'admin' and user_status = 'active')`. Keep `SECURITY DEFINER`, `search_path = public`, and the existing grants.
2. **Re-create the nine functions whose current definition reads `user_metadata`**, copying each from its latest definition and changing only the guard to `if not public.is_admin_user() then raise exception …`:
   `admin_get_audit_log`, `insert_admin_audit_entry` (both `20260411000001`); `admin_update_user_status` (`20260411000003`); `admin_swap_primary_wallet` (`20260527000000`); `admin_get_donor_detail`, `admin_list_donors`, `insert_admin_audit_read_entry` (`20260608000001`); `get_admin_recent_activity` (`20260826000000`); `is_admin_user` itself.
3. **Re-create the ten policies that read `user_metadata`** using `(select public.is_admin_user())`:
   `admin_audit_log`: `admin_insert_audit_log`, `admin_read_audit_log`; `charity_status_audit`: `admin_insert_charity_status_audit`, `admin_read_charity_status_audit`; `user_status_audit`: `admin_insert_user_status_audit`, `admin_read_user_status_audit`; `charity_verifications`: `admin_insert_charity_verifications`, `admin_read_charity_verifications`, `admin_update_charity_verifications`; `storage.objects`: `Admins can view all attestations`.
   Also switch `profiles.admin_read_all_profiles` from `app_metadata` to `is_admin_user()` for consistency. [VERIFY: in staging, that a profiles policy calling the definer function does not recurse.]
4. **Own-row access to `profiles`**: drop `Users can insert own profile` and `Users can update own profile`. Create `profiles_update_own` `for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)`. Grant no insert or delete to `authenticated` (the trigger creates rows; erasure runs through the GDPR RPC).
5. **Column privileges**: `revoke update on public.profiles from anon, authenticated;` then `grant update (<editable columns>) on public.profiles to authenticated;`. [VERIFY: the column list, by searching `src/` for `.from("profiles").update` and `.upsert`.]
6. **Guard trigger** `profiles_protect_privileged_columns`, `before update`: raise if `type`, `role`, `user_status` or `user_id` change, unless `current_user` is the function owner or `service_role`. This is redundant with step 5 by design, because column grants are easy to lose in a later `GRANT ALL`.
7. **`handle_new_user_profile()`**: copy the latest definition (`20261129000000`, which carries the vetting-form block) and replace the type expression with `case when NEW.raw_user_meta_data->>'type' = 'charity' then 'charity' else 'donor' end` (option D2-a). Never `admin`.
8. **Gate charity capabilities on verification (D2-a only; can ship as PR-1b)**: add `public.is_verified_charity(profile_id uuid)` and add it to the insert and update policies on `volunteer_opportunities`, the applicant-PII policies on `volunteer_applications`, and the hours-confirmation policies. [VERIFY: the status value that means verified in `charity_verifications` and `charity_profiles`.]
9. **Data step, run after the migration**: clear `raw_user_meta_data->'type'` = `admin` on accounts that are not admins, so the frontend stops showing admin chrome to them. Leave real admins' `profiles` rows untouched.

**Ordering hazard.** Confirm your own account has `profiles.type = 'admin'` before deploying step 1. Today you may pass only through the `user_metadata` claim, and the new guard would lock you out. Step 0.4 shows which.

### 4.3 Edge functions

- **`wallet-auth`**: stop using `accountType` for role. `createWalletUser` passes `user_metadata: { auth_method: 'wallet' }` with no `type`, and drops its own `profiles` insert, which the trigger already performs (it currently fails on conflict and is ignored). If the client says it wants a charity account, record that as intent (for example on `charity_requests`) rather than as role. [DECISION D2 decides whether a wallet-created account may be `charity` at all; recommended: no, wallet sign-up always creates a donor.]
- **`passkey-signup-init`**: already sets `type: 'donor'`; after step 7 the trigger guarantees it. No change in this PR.

### 4.4 Client

- `useUnifiedAuth.signUpWithEmail` spreads caller metadata after `type: "donor"`, so callers can override it (`src/hooks/useUnifiedAuth.ts:195`). Put `type` last. It is now cosmetic, since the trigger decides, but it should not invite a regression.
- Find the charity sign-up call that sends `type: 'charity'`. [VERIFY: component]. Under D2-a it stays; under D2-b it becomes an intent field.
- `AuthContext` resolves user type from `user_metadata.type` first, according to the comment in `20260525200000`. Make it read `profiles.type` only. [VERIFY: `src/contexts/AuthContext.tsx`, not read during planning.] Route guards remain UX; the database is the control.

### 4.5 Tests (in the same PR)

- SQL tests, run against a local Supabase stack with `supabase test db` or a plain script using two JWTs, for each route in section 1: sign up with `type: admin`, set `user_metadata.type = admin` and refresh, update own `profiles.type`, update own `user_status` while suspended, delete own profile. All must fail; your admin fixture must still pass every admin RPC.
- Jest: `useUnifiedAuth` sends no `type` override; `AuthContext` ignores `user_metadata.type`.
- Deno test for `wallet-auth`'s user creation: no `type` in metadata, no explicit profile insert.

### 4.6 Acceptance criteria (each is a pass or fail on staging)

1. `auth.signUp` with `data.type = 'admin'` produces `profiles.type = 'donor'`.
2. After `auth.updateUser({ data: { type: 'admin' } })` and a refresh, `get_admin_dashboard_stats()` raises, and `select` / `update` on `charity_verifications` return nothing or are denied.
3. `update profiles set type = 'admin'`, `set user_status = 'active'` (from a suspended account) and `delete` on one's own row are all rejected.
4. Your real admin account passes every admin RPC and can read all profiles.
5. Re-running query 0.1 shows no `FOR ALL` policy on `profiles` for `authenticated`, and query 0.3 shows no update grant on `type`, `role` or `user_status`.

### 4.7 Deploy order

Confirm your admin row → apply the migration → run the data step → deploy `wallet-auth` → deploy the frontend. The frontend can go last because the database no longer trusts anything it sends.

## 5. PR-2: challenge-based wallet signatures (GP-47, GP-80)

### 5.1 Design

The server issues the exact text to be signed, stores it, consumes it once, and rebuilds it for verification. The client never supplies the message. This is the pattern `wallet-designation-request-nonce` and `-submit` already use correctly, extended to EIP-4361 (Sign-In with Ethereum) wording, so that wallets which check the domain warn the user when a different site presents the request. No third-party auth library is needed: the server builds the string and never parses one from the client.

**Message for sign-in** (EVM; one template, built in `_shared/wallet-auth-message.ts`):

```
giveprotocol.io wants you to sign in with your Ethereum account:
0x<EIP-55 checksummed address>

Sign in to Give Protocol.

URI: https://giveprotocol.io
Version: 1
Chain ID: <chain id>
Nonce: <32 random bytes, hex>
Issued At: <ISO 8601 UTC>
Expiration Time: <Issued At + 5 minutes>
```

**Message for linking** (GP-80): same frame, with the statement `Link this wallet to Give Protocol account <user id>.` The stored row carries `purpose = 'link'` and the `user_id`, and `link-wallet` accepts it only from that signed-in user.

### 5.2 Database

New table `wallet_auth_challenges`: `nonce text primary key`, `purpose text check (purpose in ('sign_in','link'))`, `address text not null` (lowercased), `chain_id integer not null`, `domain text not null`, `user_id uuid null` (set for `link`), `message text not null`, `issued_at timestamptz`, `expires_at timestamptz`, `consumed_at timestamptz null`, `ip text null`. RLS enabled with no policies, so only the service role can touch it. Index on `expires_at`. A pg_cron job deletes rows more than a day past expiry, in the same style as `20261028000000_ofac_refresh_cron.sql`. Storing `message` verbatim removes any risk of builder drift between issue and verify.

### 5.3 Edge functions

- **New `wallet-auth-challenge`.** Input: `address`, `chainId`, `purpose`. Checks: the address is a valid EVM address; `chainId` is in a server allowlist (1, 8453, 42161, 137, 43114, plus testnets only in the staging project); the request `Origin` is in an env allowlist (`WALLET_AUTH_ORIGINS`), from which `domain` and `URI` are taken; for `link`, a valid user JWT. Rate limit: refuse when the same address or IP holds more than 10 unexpired challenges. Returns `{ nonce, message, expiresAt }`.
- **`wallet-auth` v6.** Input: `nonce`, `signature`, and nothing else; reject requests that carry `message`. Consume atomically: `update … set consumed_at = now() where nonce = $1 and purpose = 'sign_in' and consumed_at is null and expires_at > now() returning *` (the `.update().eq().is().gt().select().maybeSingle()` chain already used at `wallet-designation-submit/index.ts:192-199`). Verify `ethers.verifyMessage(row.message, signature)` equals `row.address`. Then the existing user lookup and session minting, with PR-1's creation rules. Remove `verifyTimestamp` and the `message.includes(nonce)` check entirely.
- **`link-wallet` v2.** Input: `nonce`, `signature`. Same consumption with `purpose = 'link'` and `user_id = caller`. Keep the existing "already linked to another account" check.
- **Polkadot and Solana branches.** [DECISION D4: remove them from `wallet-auth`. Recommended: remove. Moonbeam has closed, the MVP chains are EVM, the Solana branch only returns an error, and the Polkadot path doubles the surface that has to be reviewed. Re-add with an equivalent challenge when a non-EVM chain is scheduled.]
- **Smart-contract wallets.** [DECISION D3: support ERC-1271 sign-in for Safe and similar wallets now, or reject contract accounts with a clear message. Recommended: reject for this PR, and add ERC-1271 checked on the stated chain later.] [VERIFY: whether any current wallet account is a contract.]

### 5.4 Client

`useUnifiedAuth.signInWithWallet` and `linkWallet`: request a challenge for the connected address and chain, sign `message` exactly as returned, post `{ nonce, signature }`. Delete `generateNonce` and both client-built messages. Stop sending `accountType`. The legacy `window.ethereum` branch stays, but uses the same three steps.

### 5.5 Cutover

1. Deploy the table and `wallet-auth-challenge` (additive, harmless).
2. Deploy the frontend that uses the challenge flow.
3. Deploy `wallet-auth` v6 and `link-wallet` v2, which reject the old format. Between steps 2 and 3 the old path is exactly as exposed as today, so there is no regression, and the window should be minutes.
4. [DECISION D5: revoke existing sessions of wallet-only accounts at step 3, because GP-47 leaves no trace in the logs (only the request shape is logged) and misuse cannot be ruled out. Recommended: yes. Delete their rows in `auth.sessions` / `auth.refresh_tokens`; access tokens expire on their own within the JWT lifetime [VERIFY].]
5. Review every existing `user_identities` wallet link made through `link-wallet`, since GP-80 allowed links with any signature. [VERIFY: whether link timestamps can be compared with first wallet sign-in to spot anomalies.]

### 5.6 Tests

- Deno: builder output is byte-stable for fixed inputs; a consumed nonce is rejected; an expired one is rejected; a signature by a different key is rejected; a body containing `message` is rejected; two concurrent verifies of one nonce yield exactly one success; a `link` challenge is unusable for `sign_in` and by another user; a disallowed origin or chain id gets no challenge.
- Jest: the client signs the server message verbatim and never builds its own.

### 5.7 Acceptance criteria

1. A signature over any text the server did not issue (including the old format with a far-future timestamp) fails.
2. Reusing a successful `{ nonce, signature }` pair fails.
3. A historical signature from the wallet cannot link it to another account.
4. In MetaMask, the request shows the site's domain with no mismatch warning; served from another origin, it is refused at challenge time.
5. Five wallet sign-ins in a row each succeed with a fresh nonce.

## 6. Decisions

| ID  | Question                                      | Recommendation                                          |
| --- | --------------------------------------------- | ------------------------------------------------------- |
| D1  | Canonical role store                          | `profiles.type`, owner and service-role writable only   |
| D2  | Meaning of `charity` before verification      | (a) account kind; capabilities gated on verified status |
| D3  | ERC-1271 sign-in for contract wallets         | Not in this PR; clear rejection                         |
| D4  | Polkadot and Solana branches in `wallet-auth` | Remove                                                  |
| D5  | Revoke wallet-only sessions at cutover        | Yes                                                     |
| D6  | Disclosure if Step 0 finds unexpected admins  | Yours to make; not a code question                      |

## 7. Not fixed by this plan

- GP-49: confirmed placeholder emails under `wallet.giveprotocol.io` and magic-link session minting. [VERIFY: MX or catch-all on that subdomain.]
- GP-50: non-transactional wallet user creation. Small; can ride with PR-2.
- GP-58: who may change `authorized_signer_email` and `second_contact_email`. PR-1's column grants are the place to start, but the hold period is PPA 3.7 work.
- GP-81: `passkey-signup-init` confirming arbitrary emails. Fix direction: send an OTP to the address and create the account only after it is entered.
- Sessions held in `localStorage`, and `Access-Control-Allow-Origin: *` on every function.

## 8. Claude Code prompts

### PR-1

```
Task: close self-service privilege escalation in give-protocol-webapp (findings GP-79 and GP-48 in give-protocol-contracts/AUDIT_FINDINGS.md; plan in FIX_PLAN_GP-47_GP-48.md, sections 1 and 4).

Branch from main as fix/gp-79-server-authorization. Do not build on fix/auth-context-cleanup-deferred-query unless I say so.

Do:
1. Add ONE new migration implementing section 4.2 steps 1-7 exactly. Never edit an existing migration. For every function you re-create, copy its LATEST definition (file named in 4.2) and change only the admin guard; keep signature, return type, SECURITY, search_path and grants identical. For every policy, keep name, table, command and roles; change only the admin predicate.
2. Before writing step 5, search src/ for every update or upsert on profiles and list the columns the UI writes. Grant UPDATE on exactly those. If a column is ambiguous, stop and ask.
3. Implement 4.3 (wallet-auth user creation) and 4.4 (useUnifiedAuth ordering; AuthContext reads profiles.type, never user_metadata).
4. Add the tests in 4.5. SQL tests must exercise all three routes in section 1 and the admin fixture.
5. Put step 8 (verified-charity gating) in a separate commit so it can be split into PR-1b.

Do not: touch wallet-designation functions, session minting, payments, contracts, or any migration other than the new one; add auth libraries; change admin RPC signatures; run anything against the production project.

Flag, do not resolve: the verified status value for step 8; the charity sign-up component; anything in Step 0 output that contradicts the plan. Use [VERIFY:] and [DECISION:] markers in the PR description.
```

### PR-2

```
Task: replace wallet sign-in and wallet linking with server-issued, single-use challenges in give-protocol-webapp (GP-47 and GP-80; plan section 5).

Branch from main as fix/gp-47-wallet-challenge.

Do:
1. New migration: table wallet_auth_challenges per 5.2, RLS on with no policies, expires_at index, pg_cron cleanup in the style of 20261028000000_ofac_refresh_cron.sql.
2. _shared/wallet-auth-message.ts: builder for the two templates in 5.1. Store the built message in the row and verify against the stored text.
3. New function wallet-auth-challenge per 5.3: origin allowlist from env WALLET_AUTH_ORIGINS, chain id allowlist, rate limit, JWT required for purpose=link.
4. wallet-auth v6 and link-wallet v2 per 5.3: accept { nonce, signature } only, atomic consume using the same update/is/gt/select/maybeSingle chain as wallet-designation-submit/index.ts lines 192-199, verify against the stored address. Delete verifyTimestamp, the nonce-substring check and the Polkadot/Solana branches (decision D4) unless I tell you otherwise. Reject contract accounts with a clear message (D3).
5. Client per 5.4. Delete generateNonce and both client-built messages.
6. Tests per 5.6, including the concurrent double-consume case.

Do not: change session minting (generateLink/verifyOtp), the wallet-designation flow, or user-creation rules beyond what PR-1 sets; add SIWE or other auth libraries; deploy anything.

In the PR description, include the cutover order from 5.5 and leave D5 (session revocation) as an explicit [DECISION:] for me.
```
