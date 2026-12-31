/**
 * The tokens a crypto gift can be made in, and the Chainlink feed that prices
 * each in US dollars. Keep it equal to src/config/tokens.ts and
 * src/config/chainlink.ts; a Jest test compares them.
 *
 * No Deno-specific imports, so Jest can test this file directly.
 * @module _shared/onchain-tokens
 */

export interface OnchainToken {
  symbol: string;
  decimals: number;
  /** Chainlink price feed, or null for a test token */
  feed: string | null;
}

/** The address contracts use for the network's own coin */
export const NATIVE_TOKEN = "0x0000000000000000000000000000000000000000";

/**
 * Describe one token
 * @param symbol - Symbol shown to donors
 * @param decimals - Decimal places of the token
 * @param feed - Chainlink price feed, or null
 * @returns The token
 */
function token(
  symbol: string,
  decimals: number,
  feed: string | null = null,
): OnchainToken {
  return { symbol, decimals, feed };
}

const FEEDS = {
  baseEth: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  ethereumEth: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419",
  arbitrumEth: "0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612",
  optimismEth: "0x13e3Ee699D1909E989722E753853AE30b17e08c5",
  optimismUsdc: "0x16a9FA2FDa030272Ce99B29CF780dFA30361E0f3",
  polygonEth: "0xF9680D99D6C9589e2a93a78A04A279e509205945",
  avalancheAvax: "0x0A77230d17318075983913bC2145DB16C7366156",
};

/** The two test tokens and the network's coin on a test network */
const testTokens = (
  native: string,
  give: string,
  usdc: string,
): Record<string, OnchainToken> => ({
  [NATIVE_TOKEN]: token(native, 18),
  [give]: token("GIVE", 18),
  [usdc]: token("tUSDC", 6),
});

const GIVE = "0xc74bF780F52B93F05b63888C51D42aE7ECcD2513";
const TEST_USDC = "0x0c8dF41132ca3966dF9BBEe95De619c8128995B8";
const TESTNET_WETH = "0x4200000000000000000000000000000000000006";

/** Tokens by chain ID and address. Look them up with findOnchainToken. */
export const ONCHAIN_TOKENS: Readonly<
  Record<number, Readonly<Record<string, OnchainToken>>>
> = {
  // Base
  8453: {
    [NATIVE_TOKEN]: token("ETH", 18, FEEDS.baseEth),
    "0x4200000000000000000000000000000000000006": token(
      "WETH",
      18,
      FEEDS.baseEth,
    ),
    "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913": token(
      "USDC",
      6,
      "0x7e860098F58bBFC8648a4311b374B1D669a2bc6B",
    ),
    "0xfde4c96C8593536E31f229d6156B4D8d02642F84": token(
      "USDT",
      6,
      "0xf19d560eB8d2ADf07BD6D13ed03e1D11215721F9",
    ),
    "0x50c5725949A6f0C72e6C4a641F24049b1AE50DB8": token(
      "DAI",
      18,
      "0x591e79239a7d679378eC8c847e5038150364C78F",
    ),
  },
  // Ethereum
  1: {
    [NATIVE_TOKEN]: token("ETH", 18, FEEDS.ethereumEth),
    "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2": token(
      "WETH",
      18,
      FEEDS.ethereumEth,
    ),
    "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48": token(
      "USDC",
      6,
      "0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6",
    ),
    "0xdAC17F958D2ee523a2206206994597C13D831ec7": token(
      "USDT",
      6,
      "0x3E7d1eAB13ad0104d2750B8863b489D65364e32D",
    ),
    "0x6B175474E89094C44Da98b954EedeAC495271d0F": token(
      "DAI",
      18,
      "0xAed0c38402a5d19df6E4c03F4E2DceD6e29c1ee9",
    ),
  },
  // Arbitrum
  42161: {
    [NATIVE_TOKEN]: token("ETH", 18, FEEDS.arbitrumEth),
    "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1": token(
      "WETH",
      18,
      FEEDS.arbitrumEth,
    ),
    "0xaf88d065e77c8cC2239327C5EDb3A432268e5831": token(
      "USDC",
      6,
      "0x50834F3163758fcC1Df9973b6e91f0F0F0434aD3",
    ),
    "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9": token(
      "USDT",
      6,
      "0x3f3f5dF88dC9F13eac63DF89EC16ef6e7E25DdE7",
    ),
    "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1": token(
      "DAI",
      18,
      "0xc5C8E77B397E531B8EC06BFb0048328B30E9eCfB",
    ),
    "0x912CE59144191C1204E64559FE8253a0e49E6548": token(
      "ARB",
      18,
      "0xb2A824043730FE05F3DA2efaFa1CBbe83fa548D6",
    ),
  },
  // Polygon
  137: {
    [NATIVE_TOKEN]: token(
      "POL",
      18,
      "0xAB594600376Ec9fD91F8e885dADF0CE036862dE0",
    ),
    "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619": token(
      "WETH",
      18,
      FEEDS.polygonEth,
    ),
    "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359": token(
      "USDC",
      6,
      "0xfE4A8cc5b5B2366C1B58Bea3858e81843581b2F7",
    ),
    "0xc2132D05D31c914a87C6611C10748AEb04B58e8F": token(
      "USDT",
      6,
      "0x0A6513e40db6EB1b165753AD52E80663aeA50545",
    ),
    "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063": token(
      "DAI",
      18,
      "0x4746DeC9e833A82EC7C2C1356372CcF2cfcD2F3D",
    ),
  },
  // Avalanche
  43114: {
    [NATIVE_TOKEN]: token("AVAX", 18, FEEDS.avalancheAvax),
    "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7": token(
      "WAVAX",
      18,
      FEEDS.avalancheAvax,
    ),
    "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E": token(
      "USDC",
      6,
      "0xF096872672F44d6EBA71458D74fe67F9a77a23B9",
    ),
    "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7": token(
      "USDT",
      6,
      "0xEBE676ee90Fe1112671f19b6B7459bC678B67e8a",
    ),
    "0xd586E7F844cEa2F87f50152665BCbc2C279D8d70": token(
      "DAI.e",
      18,
      "0x51D7180edA2260cc4F6e4EebB82FEF5c3c2B8300",
    ),
  },
  // Optimism
  10: {
    [NATIVE_TOKEN]: token("ETH", 18, FEEDS.optimismEth),
    "0x4200000000000000000000000000000000000006": token(
      "WETH",
      18,
      FEEDS.optimismEth,
    ),
    // Bridged USDC has no feed of its own; it converts one for one
    "0x7F5c764cBc14f9669B88837ca1490cCa17c31607": token(
      "USDC.e",
      6,
      FEEDS.optimismUsdc,
    ),
    "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85": token(
      "USDC",
      6,
      FEEDS.optimismUsdc,
    ),
    "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58": token(
      "USDT",
      6,
      "0xECef79E109e997bCA29c1c0897ec9d7b03647F5E",
    ),
    "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1": token(
      "DAI",
      18,
      "0x8dBa75e83DA73cc766A7e5a0ee71F656BAb470d6",
    ),
    "0x4200000000000000000000000000000000000042": token(
      "OP",
      18,
      "0x0D276FC14719f9292D5C1eA2198673d1f4269246",
    ),
  },
  // Test networks. Their gifts are never priced.
  84532: {
    ...testTokens("ETH", GIVE, TEST_USDC),
    [TESTNET_WETH]: token("WETH", 18),
  },
  11155420: {
    ...testTokens("ETH", GIVE, TEST_USDC),
    [TESTNET_WETH]: token("WETH", 18),
  },
  421614: testTokens("ETH", GIVE, TEST_USDC),
  80002: testTokens("POL", GIVE, TEST_USDC),
  43113: testTokens("AVAX", GIVE, TEST_USDC),
  11155111: testTokens(
    "ETH",
    "0x586Bf64467f7838505c08c84056852dF5B5b1AfF",
    "0x64bb78cd1c3D691e67bC0A612b40168B61EB4c44",
  ),
};

/**
 * Find a token whatever the case of its address
 * @param chainId - Chain the token is on
 * @param address - Token address
 * @returns The token, or undefined when the app does not offer it
 */
export function findOnchainToken(
  chainId: number,
  address: string,
): OnchainToken | undefined {
  const wanted = address.toLowerCase();
  return Object.entries(ONCHAIN_TOKENS[chainId] ?? {}).find(
    ([known]) => known.toLowerCase() === wanted,
  )?.[1];
}
