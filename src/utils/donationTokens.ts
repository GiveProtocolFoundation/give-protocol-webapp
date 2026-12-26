/**
 * Donor-facing token helpers.
 *
 * The current donation contract accepts ERC-20 tokens only, so on chains whose native
 * coin is ETH (or AVAX) the app offers the canonical wrapped token (WETH,
 * WAVAX). Donors think in ETH, not WETH, so the UI labels that option with the
 * native symbol and wraps the donor's native coin on their behalf, in a step
 * they see and sign, when their wrapped balance does not cover the amount.
 * That contract call always uses the wrapped token's address. DonationV3 takes
 * the native coin directly; where it does, the wrapped option is hidden.
 */

import { CHAIN_TOKENS, type TokenConfig } from "@/config/tokens";
import { getDonationDeployment, type ChainId } from "@/config/contracts";

/** Wrapped-token symbols that donors should see under the underlying coin's symbol. */
const DISPLAY_SYMBOL_OVERRIDES: Readonly<Record<string, string>> = {
  WETH: "ETH",
  WAVAX: "AVAX",
};

/** Smallest donatable value, in the display currency, used when a token has no minDonation. */
export const MIN_DONATABLE_FIAT = 1;

/**
 * Get the configured token list for a chain without the Base fallback that
 * getTokensForChain applies.
 * @param chainId - Chain to look up
 * @returns The chain's tokens, or an empty list for unknown chains
 */
function getChainTokenList(chainId: number | null | undefined): TokenConfig[] {
  if (chainId === null || chainId === undefined) return [];
  return CHAIN_TOKENS?.[chainId as ChainId] ?? [];
}

/**
 * Get the chain's native coin entry (ETH, POL, AVAX).
 * @param chainId - Chain to look up
 * @returns The native token config, or undefined
 */
export function getNativeToken(
  chainId: number | null | undefined,
): TokenConfig | undefined {
  return getChainTokenList(chainId).find((token) => token.isNative);
}

/**
 * Get the wrapped form of the chain's native coin (WETH on ETH chains, WAVAX
 * on Avalanche). Returns undefined where the donation list has no wrapper for
 * the native coin (for example Polygon, whose WETH is bridged ETH, not wrapped POL).
 * @param chainId - Chain to look up
 * @returns The wrapped-native token config, or undefined
 */
export function getWrappedNativeToken(
  chainId: number | null | undefined,
): TokenConfig | undefined {
  const tokens = getChainTokenList(chainId);
  const native = tokens.find((token) => token.isNative);
  if (!native) return undefined;
  return tokens.find(
    (token) =>
      !token.isNative &&
      token.coingeckoId === native.coingeckoId &&
      DISPLAY_SYMBOL_OVERRIDES[token.symbol] === native.symbol,
  );
}

/**
 * Whether the token is the wrapped form of the chain's native coin, so the
 * donor's native balance can be wrapped to fund the donation.
 * @param token - Token to check
 * @param chainId - Connected chain
 * @returns True when the native coin can be wrapped into this token
 */
export function isWrappedNativeToken(
  token: Pick<TokenConfig, "address"> | null | undefined,
  chainId: number | null | undefined,
): boolean {
  if (!token) return false;
  const wrapped = getWrappedNativeToken(chainId);
  return (
    wrapped !== undefined &&
    wrapped.address.toLowerCase() === token.address.toLowerCase()
  );
}

/**
 * Drop the wrapped-native option when the native coin itself is offered, so
 * donors do not see "ETH" twice.
 * @param tokens - Tokens to offer
 * @param chainId - Chain they belong to
 * @returns The tokens without a duplicate native option
 */
export function hideWrappedNative(
  tokens: TokenConfig[],
  chainId: number | null | undefined,
): TokenConfig[] {
  if (!tokens.some((token) => token.isNative)) return tokens;
  return tokens.filter((token) => !isWrappedNativeToken(token, chainId));
}

/**
 * The symbol to show donors for a token (ETH for WETH, AVAX for WAVAX).
 * @param token - Token to label
 * @returns Display symbol
 */
export function getDisplaySymbol(token: Pick<TokenConfig, "symbol">): string {
  return DISPLAY_SYMBOL_OVERRIDES[token.symbol] ?? token.symbol;
}

/**
 * Copy of a token with its donor-facing symbol, for display and formatting
 * only. Never pass the result to contract calls or balance lookups keyed by symbol.
 * @param token - Token to relabel
 * @returns Token copy whose symbol is the display symbol
 */
export function toDisplayToken<T extends Pick<TokenConfig, "symbol">>(
  token: T,
): T {
  const symbol = getDisplaySymbol(token);
  return symbol === token.symbol ? token : { ...token, symbol };
}

/**
 * Amount of native coin that must be wrapped so the wrapped balance covers
 * the donation.
 * @param requiredAmount - Donation amount in raw token units
 * @param wrappedBalance - Donor's current wrapped balance in raw units
 * @returns Raw amount to wrap (0n when the wrapped balance already covers it)
 */
export function getWrapShortfall(
  requiredAmount: bigint,
  wrappedBalance: bigint,
): bigint {
  return requiredAmount > wrappedBalance ? requiredAmount - wrappedBalance : 0n;
}

/**
 * Spendable amount for a donation option: the token balance plus, for a
 * wrapped-native option, the native balance left after a gas reserve.
 * @param tokenBalance - Balance of the token itself (null while unknown)
 * @param nativeBalance - Native coin balance, or null when not applicable
 * @param gasReserve - Native amount to keep back for transaction fees
 * @returns Spendable amount, or null while the token balance is unknown
 */
export function computeSpendableBalance(
  tokenBalance: number | null,
  nativeBalance: number | null,
  gasReserve: number,
): number | null {
  if (tokenBalance === null) return null;
  if (nativeBalance === null) return tokenBalance;
  return tokenBalance + Math.max(0, nativeBalance - Math.max(0, gasReserve));
}

/**
 * Tokens a donor can give on a chain: the ERC-20 tokens the contracts accept
 * (narrowed by the admin-enabled list when it has loaded), plus the native
 * coin when it can be wrapped into one of them or DonationV3 takes it directly.
 * @param chainId - Chain to look up
 * @param supportedSymbols - Admin-enabled token symbols, or null to allow all
 * @returns Donatable tokens for the chain
 */
export function getDonatableTokens(
  chainId: number,
  supportedSymbols: string[] | null,
): TokenConfig[] {
  const erc20 = getChainTokenList(chainId).filter(
    (token) =>
      !token.isNative &&
      (supportedSymbols === null || supportedSymbols.includes(token.symbol)),
  );
  const wrapped = getWrappedNativeToken(chainId);
  const native = getNativeToken(chainId);
  if (native && getDonationDeployment(chainId as ChainId)?.version === "v3") {
    return [native, ...erc20];
  }
  const canWrap =
    wrapped !== undefined &&
    native !== undefined &&
    erc20.some((token) => token.address === wrapped.address);
  return canWrap && native ? [native, ...erc20] : erc20;
}

/**
 * Whether a balance is large enough to donate: at least the token's
 * minDonation, or worth at least MIN_DONATABLE_FIAT when a price is known, or above
 * zero when neither is available.
 * @param token - Token held
 * @param balance - Balance in token units
 * @param price - Token price in the display currency, if known
 * @returns True when the balance can fund a donation
 */
export function isDonatableBalance(
  token: Pick<TokenConfig, "minDonation">,
  balance: number,
  price: number | undefined,
): boolean {
  if (!(balance > 0)) return false;
  if (token.minDonation !== undefined) return balance >= token.minDonation;
  if (price !== undefined && price > 0) {
    return balance * price >= MIN_DONATABLE_FIAT;
  }
  return true;
}
