import { CHAIN_CONFIGS, CHAIN_IDS, type ChainId } from "@/config/contracts";
import { getChainContractAddresses } from "@/config/env";

/**
 * Single source of truth for Give Protocol's recorded platform fee rate.
 *
 * Decided via governance decision `dec_0mw1jr9sb5ar650jkt4qrgn2m` (MVP-DON-02):
 * 0.5% (50 basis points). Every user-facing fee disclosure, fallback, and
 * calculation in the webapp must import from this module rather than
 * hardcoding a literal percentage or basis-point value.
 */
export const PLATFORM_FEE_DECISION_ID = "dec_0mw1jr9sb5ar650jkt4qrgn2m";

/** ISO-8601 UTC timestamp when `PLATFORM_FEE_DECISION_ID` was approved. */
export const PLATFORM_FEE_DECIDED_AT = "2026-12-05T15:14:48.160Z";

/** Basis-points denominator matching `DurationDonation.BASIS_POINTS`. */
export const PLATFORM_FEE_BASIS_POINTS_DENOMINATOR = 10_000;

/** On-chain maximum platform fee cap matching `DurationDonation.MAX_FEE_RATE` (5%). */
export const PLATFORM_FEE_MAX_BPS = 500;

/** Recorded platform fee rate in basis points (50 bps = 0.5%). */
export const PLATFORM_FEE_BPS = 50;

/** Recorded platform fee rate as a percentage number (0.5 for 0.5%). */
export const PLATFORM_FEE_PERCENT = PLATFORM_FEE_BPS / 100;

/** Recorded platform fee rate as a decimal multiplier (0.005 for 0.5%). */
export const PLATFORM_FEE_RATIO =
  PLATFORM_FEE_BPS / PLATFORM_FEE_BASIS_POINTS_DENOMINATOR;

/**
 * Formats a basis-point integer as a concise percentage string
 * (e.g. `50` -> `"0.5%"`, `100` -> `"1%"`, `250` -> `"2.5%"`).
 *
 * @param bps - Fee rate in basis points.
 * @returns Human-readable percentage string.
 */
export function formatBpsAsPercent(bps: number): string {
  const pct = Number((bps / 100).toFixed(2));
  return `${pct}%`;
}

/**
 * Calculates the platform fee for a given gross amount using basis-point arithmetic.
 *
 * @param amount - Gross donation amount.
 * @param feeBps - Fee rate in basis points (defaults to `PLATFORM_FEE_BPS`).
 * @returns Computed platform fee amount.
 */
export function calculatePlatformFeeBps(
  amount: number,
  feeBps: number = PLATFORM_FEE_BPS,
): number {
  return (amount * feeBps) / PLATFORM_FEE_BASIS_POINTS_DENOMINATOR;
}

/** A recorded timelock operation from `give-protocol-contracts/deployments/upgrade-ops-*.json`. */
export interface TimelockOpsRecord {
  opKey: string;
  opId: string;
  scheduledTxHash: string;
  eta: string;
  executedTxHash: string | null;
  executedBlock: number | null;
  changedFeeRate: boolean;
  note: string;
}

/** Monitored on-chain contract whose `platformFeeRate()` is checked against `PLATFORM_FEE_BPS`. */
export interface MonitoredFeeContract {
  chainKey: "base" | "polygon" | "ethereum" | "arbitrum" | "avalanche";
  chainId: ChainId;
  chainName: string;
  contractName: "DurationDonation";
  /** Verified live proxy address (may be overridden by VITE_<CHAIN>_DONATION_ADDRESS). */
  proxyAddress: string;
  timelockAddress: string;
  proposerAddress: string;
  executorAddress: string;
  timelockDelaySeconds: number;
  rpcUrls: string[];
  blockExplorerUrl: string;
  /** Recorded timelock operations from `deployments/upgrade-ops-<chain>.json`. */
  opsHistory: TimelockOpsRecord[];
}

/** Standard TimelockController delay enforced on all 5 mainnet proxies (72 hours). */
export const TIMELOCK_MIN_DELAY_SECONDS = 259_200;
export const TIMELOCK_MIN_DELAY_HOURS = 72;

/**
 * Resolves the proxy address for a chain, preferring the configured env var
 * when present and falling back to the verified deployment address from
 * `give-protocol-contracts/deployments/upgrade-config.json`.
 */
function resolveProxyAddress(
  chainId: ChainId,
  verifiedAddress: string,
): string {
  const configured = getChainContractAddresses(chainId).DONATION;
  if (configured && configured.startsWith("0x") && configured.length === 42) {
    return configured;
  }
  return verifiedAddress;
}

/**
 * The 5 live mainnet `DurationDonation` proxies verified in
 * `give-protocol-contracts/deployments/upgrade-config.json` and their
 * corresponding timelock upgrade ops from `deployments/upgrade-ops-*.json`.
 */
export const FEE_MONITORED_CONTRACTS: readonly MonitoredFeeContract[] = [
  {
    chainKey: "base",
    chainId: CHAIN_IDS.BASE,
    chainName: "Base",
    contractName: "DurationDonation",
    proxyAddress: resolveProxyAddress(
      CHAIN_IDS.BASE,
      "0x712461A7dFc0bf480023bbCB492F97F7c9d40A54",
    ),
    timelockAddress: "0xB08DC3A8D3d0a003a8cafC0a8b01ec7D024FDb74",
    proposerAddress: "0x47bC8683b0D86296Cd596BfD2c670C0eD6D2De81",
    executorAddress: "0x47bC8683b0D86296Cd596BfD2c670C0eD6D2De81",
    timelockDelaySeconds: TIMELOCK_MIN_DELAY_SECONDS,
    rpcUrls: CHAIN_CONFIGS[CHAIN_IDS.BASE].rpcUrls,
    blockExplorerUrl: CHAIN_CONFIGS[CHAIN_IDS.BASE].blockExplorerUrls[0],
    opsHistory: [
      {
        opKey: "upgrade-to-v2",
        opId: "0x0d0c8f4f2d8c935fe6e7ce35dd0396e838a95bac1a221ff83313c66383f99b75",
        scheduledTxHash:
          "0x7600a299a919448d783ac07c57ff38ae2e2b8b16736fcc12e123c358234e6c75",
        eta: "2026-11-25T22:09:53.000Z",
        executedTxHash:
          "0x82d8d0f798be09fb6e3379953dc2f7828c5bac522976e2c0935d73ef83edd116",
        executedBlock: 62349904,
        changedFeeRate: false,
        note: "V1 -> V2 proxy upgrade (caps/allowlist); slot 5 platformFeeRate preserved unchanged.",
      },
    ],
  },
  {
    chainKey: "polygon",
    chainId: CHAIN_IDS.POLYGON,
    chainName: "Polygon PoS",
    contractName: "DurationDonation",
    proxyAddress: resolveProxyAddress(
      CHAIN_IDS.POLYGON,
      "0x4B72749185Af4d49bd239b8Eb5D507Ee235de926",
    ),
    timelockAddress: "0xCF213aDFa7e67b80c3Be4e7FEb57038531A5011e",
    proposerAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    executorAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    timelockDelaySeconds: TIMELOCK_MIN_DELAY_SECONDS,
    rpcUrls: CHAIN_CONFIGS[CHAIN_IDS.POLYGON].rpcUrls,
    blockExplorerUrl: CHAIN_CONFIGS[CHAIN_IDS.POLYGON].blockExplorerUrls[0],
    opsHistory: [
      {
        opKey: "upgrade-to-v2",
        opId: "0x6952c75af15b9ebf2b28dee950245dfa8d6157379e1276c56eb54df4c75280d1",
        scheduledTxHash:
          "0x03d257fc44caa31bc1c26440609f3a6ad0e747ec76f891309bb5fcf94bd84e0b",
        eta: "2026-11-25T22:12:56.000Z",
        executedTxHash:
          "0x2e468878fc8f07b8602a54bfd4962e47034e9a9395756b63a20feb8ee2ededc5",
        executedBlock: 97969935,
        changedFeeRate: false,
        note: "V1 -> V2 proxy upgrade (caps/allowlist); slot 5 platformFeeRate preserved unchanged.",
      },
    ],
  },
  {
    chainKey: "ethereum",
    chainId: CHAIN_IDS.ETHEREUM,
    chainName: "Ethereum",
    contractName: "DurationDonation",
    proxyAddress: resolveProxyAddress(
      CHAIN_IDS.ETHEREUM,
      "0x4B72749185Af4d49bd239b8Eb5D507Ee235de926",
    ),
    timelockAddress: "0xCF213aDFa7e67b80c3Be4e7FEb57038531A5011e",
    proposerAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    executorAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    timelockDelaySeconds: TIMELOCK_MIN_DELAY_SECONDS,
    rpcUrls: [
      "https://eth.drpc.org",
      ...CHAIN_CONFIGS[CHAIN_IDS.ETHEREUM].rpcUrls,
    ],
    blockExplorerUrl: CHAIN_CONFIGS[CHAIN_IDS.ETHEREUM].blockExplorerUrls[0],
    opsHistory: [
      {
        opKey: "upgrade-to-v2",
        opId: "0x96a6d5ae639aacb9a379e6ff9cb026dd7cac0c1ce8f78e043b36911f7f9711c5",
        scheduledTxHash:
          "0x58bfe465998acae5bf5a515d0bc3a53ca2de1d49b39aaa65409ee7150f1e7148",
        eta: "2026-11-25T22:13:59.000Z",
        executedTxHash:
          "0x41670d71259a0f276d50683798ab8145ca2509c896c932a9780f0e146106a220",
        executedBlock: 26496407,
        changedFeeRate: false,
        note: "V1 -> V2 proxy upgrade (caps/allowlist); slot 5 platformFeeRate preserved unchanged.",
      },
    ],
  },
  {
    chainKey: "arbitrum",
    chainId: CHAIN_IDS.ARBITRUM,
    chainName: "Arbitrum One",
    contractName: "DurationDonation",
    proxyAddress: resolveProxyAddress(
      CHAIN_IDS.ARBITRUM,
      "0x4B72749185Af4d49bd239b8Eb5D507Ee235de926",
    ),
    timelockAddress: "0xCF213aDFa7e67b80c3Be4e7FEb57038531A5011e",
    proposerAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    executorAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    timelockDelaySeconds: TIMELOCK_MIN_DELAY_SECONDS,
    rpcUrls: CHAIN_CONFIGS[CHAIN_IDS.ARBITRUM].rpcUrls,
    blockExplorerUrl: CHAIN_CONFIGS[CHAIN_IDS.ARBITRUM].blockExplorerUrls[0],
    opsHistory: [
      {
        opKey: "upgrade-to-v2",
        opId: "0x4ea670d7a24a10daf908af01bac61870486a65196d480ee6e74b1677a7375372",
        scheduledTxHash:
          "0x288d5a5bd598aa5f68eddf77a18e99b321c8a74e68826a4e88650de5edced8dd",
        eta: "2026-11-25T22:14:55.000Z",
        executedTxHash:
          "0x60b8d2005bf3928870217ff744b8caafd7e067150af99e9d738fa503c2891b63",
        executedBlock: 527608598,
        changedFeeRate: false,
        note: "V1 -> V2 proxy upgrade (caps/allowlist); slot 5 platformFeeRate preserved unchanged.",
      },
    ],
  },
  {
    chainKey: "avalanche",
    chainId: CHAIN_IDS.AVALANCHE,
    chainName: "Avalanche C-Chain",
    contractName: "DurationDonation",
    proxyAddress: resolveProxyAddress(
      CHAIN_IDS.AVALANCHE,
      "0x4B72749185Af4d49bd239b8Eb5D507Ee235de926",
    ),
    timelockAddress: "0xCF213aDFa7e67b80c3Be4e7FEb57038531A5011e",
    proposerAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    executorAddress: "0x399B5C9f102eA825f6960BF9Ec2d0A679B9e8266",
    timelockDelaySeconds: TIMELOCK_MIN_DELAY_SECONDS,
    rpcUrls: CHAIN_CONFIGS[CHAIN_IDS.AVALANCHE].rpcUrls,
    blockExplorerUrl: CHAIN_CONFIGS[CHAIN_IDS.AVALANCHE].blockExplorerUrls[0],
    opsHistory: [
      {
        opKey: "upgrade-to-v2",
        opId: "0x7e4354fabefd608af9bb515ba4e8c421a7a3d067db45f14434eabc87a2e4218a",
        scheduledTxHash:
          "0x8aca1396c8aee48cbb6fbbf173fe1b40a646dd68eb34fd9448945a4dff03ab4f",
        eta: "2026-11-25T22:15:30.000Z",
        executedTxHash:
          "0xdbba9a3a2abaa8809245a23a270eeff294c0bd7a2d134cb4eb5d0eb87e93504e",
        executedBlock: 101404826,
        changedFeeRate: false,
        note: "V1 -> V2 proxy upgrade (caps/allowlist); slot 5 platformFeeRate preserved unchanged.",
      },
    ],
  },
];
