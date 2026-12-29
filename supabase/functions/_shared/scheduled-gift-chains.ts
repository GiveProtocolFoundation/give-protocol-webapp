/**
 * Where scheduled crypto gifts live, and the tokens our form offers for them.
 *
 * No Deno-specific imports, so Jest can test this file directly.
 * @module _shared/scheduled-gift-chains
 */

export interface ScheduledGiftChain {
  chainId: number;
  name: string;
  /** CharityScheduledDistribution proxy */
  contract: string;
  /**
   * Tokens we pay out. The contract accepts any token, so without this list a
   * stranger's token contract would run on our gas. Keep it equal to the
   * tokens in src/config/tokens.ts; a Jest test compares them.
   */
  tokens: readonly string[];
}

/** Mainnets on which the web app offers scheduled gifts. */
export const SCHEDULED_GIFT_CHAINS: readonly ScheduledGiftChain[] = [
  {
    chainId: 8453,
    name: "Base",
    contract: "0x046c6379108eb86275d6b9d4070D4E2c7d3e451B",
    tokens: [
      "0x4200000000000000000000000000000000000006",
      "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      "0xfde4c96C8593536E31f229d6156B4D8d02642F84",
      "0x50c5725949A6f0C72e6C4a641F24049b1AE50DB8",
    ],
  },
  {
    chainId: 1,
    name: "Ethereum",
    contract: "0x0a34DD6eDd62C1Ae7516a6794c5f57464992F141",
    tokens: [
      "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
      "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    ],
  },
  {
    chainId: 42161,
    name: "Arbitrum",
    contract: "0x0a34DD6eDd62C1Ae7516a6794c5f57464992F141",
    tokens: [
      "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
      "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
      "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
      "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1",
      "0x912CE59144191C1204E64559FE8253a0e49E6548",
    ],
  },
  {
    chainId: 137,
    name: "Polygon",
    contract: "0x0a34DD6eDd62C1Ae7516a6794c5f57464992F141",
    tokens: [
      "0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619",
      "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
      "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
      "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063",
    ],
  },
  {
    chainId: 43114,
    name: "Avalanche",
    contract: "0x0a34DD6eDd62C1Ae7516a6794c5f57464992F141",
    tokens: [
      "0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7",
      "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E",
      "0x9702230A8Ea53601f5cD2dc00fDBc13d4dF4A8c7",
      "0xd586E7F844cEa2F87f50152665BCbc2C279D8d70",
    ],
  },
  {
    chainId: 10,
    name: "Optimism",
    contract: "0x2993419023717cA5F8a387ED4A4242D72CB062a7",
    tokens: [
      "0x4200000000000000000000000000000000000006",
      "0x7F5c764cBc14f9669B88837ca1490cCa17c31607",
      "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
      "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58",
      "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1",
      "0x4200000000000000000000000000000000000042",
    ],
  },
];
