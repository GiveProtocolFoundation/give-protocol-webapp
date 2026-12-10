-- MVP-DON-07 / MVP-CHR-08: Multi-chain metadata on public.donations
-- Enables accurate token symbol, USD value at time of donation, and per-chain
-- block explorer links across all 6 MVP EVM chains (Ethereum, Base, Optimism,
-- Arbitrum, Polygon, Avalanche).

ALTER TABLE public.donations
  ADD COLUMN IF NOT EXISTS chain_id INTEGER,
  ADD COLUMN IF NOT EXISTS token_symbol TEXT DEFAULT 'ETH',
  ADD COLUMN IF NOT EXISTS amount_usd NUMERIC(14,2);

CREATE INDEX IF NOT EXISTS idx_donations_chain_id
  ON public.donations (chain_id)
  WHERE chain_id IS NOT NULL;

COMMENT ON COLUMN public.donations.chain_id IS
  'EVM chain ID where the crypto donation was executed (e.g. 8453 Base, 1 Ethereum, 10 Optimism, 42161 Arbitrum, 137 Polygon, 43114 Avalanche).';
COMMENT ON COLUMN public.donations.token_symbol IS
  'Token symbol donated (e.g. ETH, USDC, MATIC, AVAX).';
COMMENT ON COLUMN public.donations.amount_usd IS
  'USD equivalent value of the crypto donation at time of contribution.';
