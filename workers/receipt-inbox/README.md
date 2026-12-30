# Give Protocol Receipt Inbox Worker

Cloudflare Email Worker that accepts forwarded tax receipts at `<alias>@in.giveprotocol.net`, encrypts the raw message to the donor's HPKE public key in memory, and stores only ciphertext in Supabase Storage (`receipt-inbox`).

- Never parses the email body.
- Never logs sender, subject, or message content.
- Answers unknown and disabled aliases identically (`Recipient unavailable`).
- Enforces 10 MB per email, daily per-alias limit, and 100 MB account quota.
- Propagates storage/DB failures so the sender's mail server retries.

## Deploy

1. In Cloudflare Dashboard → **Email → Email Routing**, enable Email Routing on **`in.giveprotocol.net`** (subdomain only, leaving the apex free).
2. Install dependencies & configure secrets:
   ```bash
   cd workers/receipt-inbox
   npm install
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler deploy
   ```
3. In Cloudflare → **Email Routing → Routing rules**, set the catch-all rule for `*@in.giveprotocol.net` to **Send to a Worker → `give-protocol-receipt-inbox`**.
