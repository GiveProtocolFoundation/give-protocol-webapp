/**
 * DonationV3 test deployments, copied from deployments/v2/<network>.json in
 * give-protocol-contracts. The addresses are public and hold test money only.
 *
 * Main network addresses are never listed here. They come from environment
 * variables, so that opening donations on a main network stays a deliberate
 * step after the external audit.
 */

/** Addresses the app needs from one test deployment. */
export interface TestnetDeployment {
  DONATION_V3: string;
  /** 18-decimal test token */
  TOKEN: string;
  /** 6-decimal test token */
  TEST_USDC: string;
}

/** The deployment that has the same addresses on five of the six networks. */
const SHARED_DEPLOYMENT: TestnetDeployment = {
  DONATION_V3: "0x309bAe01F7a3937150FBf13b2fc23D13701D2dc7",
  TOKEN: "0xc74bF780F52B93F05b63888C51D42aE7ECcD2513",
  TEST_USDC: "0x0c8dF41132ca3966dF9BBEe95De619c8128995B8",
};

/** Test deployments keyed by chain ID. */
export const TESTNET_DEPLOYMENTS: Readonly<Record<number, TestnetDeployment>> =
  {
    84532: SHARED_DEPLOYMENT, // Base Sepolia
    11155420: SHARED_DEPLOYMENT, // Optimism Sepolia
    421614: SHARED_DEPLOYMENT, // Arbitrum Sepolia
    80002: SHARED_DEPLOYMENT, // Polygon Amoy
    43113: SHARED_DEPLOYMENT, // Avalanche Fuji
    // Ethereum Sepolia
    11155111: {
      DONATION_V3: "0x234594F44F6039ee56249A7262372E9b3F46d072",
      TOKEN: "0x586Bf64467f7838505c08c84056852dF5B5b1AfF",
      TEST_USDC: "0x64bb78cd1c3D691e67bC0A612b40168B61EB4c44",
    },
  };
