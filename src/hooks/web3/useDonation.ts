import { useState } from "react";
import { useContract } from "./useContract";
import { useWeb3 } from "@/contexts/Web3Context";
import { useToast } from "@/contexts/ToastContext";
import {
  parseEther,
  parseUnits,
  getAddress,
  isAddress,
  Contract,
  type Provider,
} from "ethers";
import { Logger } from "@/utils/logger";
import { trackTransaction } from "@/lib/sentry";
import { getContractAddress, CHAIN_IDS } from "@/config/contracts";
import { getEVMChainConfig, type EVMChainId } from "@/config/chains";
import {
  checkCharityRegistration,
  charityNotReadyMessage,
} from "@/utils/charityRegistration";
import {
  WRAPPED_NATIVE_ABI,
  getRequiredWrapAmount,
  wrapNative,
} from "@/utils/wrapNative";

// Minimal ERC20 ABI for allowance, approve, and decimals. `decimals()` is read
// on-chain so amounts scale correctly for 6-decimal stablecoins (USDC/USDT) as
// well as 18-decimal tokens.
const ERC20_ABI = [
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
];

// EIP-5792 atomic-batch tuning (wallet_sendCalls / wallet_getCallsStatus).
const EIP5792_STATUS_POLL_MS = 1000;
const EIP5792_TIMEOUT_MS = 90_000;

export enum DonationType {
  _NATIVE = "native", // Prefixed with _ as currently unused
  _TOKEN = "token", // Prefixed with _ as currently unused
}

export enum PoolType {
  _DIRECT = "direct", // Prefixed with _ as currently unused
  _EQUITY = "equity", // Prefixed with _ as currently unused
}

interface DonationParams {
  charityAddress: string;
  amount: string;
  type: DonationType;
  _tokenAddress?: string; // Prefixed with _ as currently unused
  poolType?: PoolType;
  /**
   * The token is the chain's wrapped native coin (WETH/WAVAX): wrap the
   * donor's native coin first when their wrapped balance is short.
   */
  wrapNativeIfNeeded?: boolean;
}

/** A single call within an EIP-5792 `wallet_sendCalls` batch. */
interface Eip5792Call {
  to: string;
  data: string;
  value?: string;
}

/** Minimal EIP-1193/EIP-5792 provider surface used for atomic batching. */
interface Eip5792Provider {
  send: (method: string, params: unknown[]) => Promise<unknown>;
}

/** Shape returned by EIP-5792 `wallet_getCallsStatus`. */
interface Eip5792CallsStatus {
  status?: string;
}

/**
 * Narrow an unknown value to an EIP-5792 provider when it exposes a callable
 * `send` method. Keeps the runtime check and type narrowing in one place so
 * callers do not cast an ethers provider directly.
 * @param value - The value to inspect (typically an ethers provider).
 * @returns An EIP-5792 provider, or undefined when `send` is absent.
 */
function toEip5792Provider(value: unknown): Eip5792Provider | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as { send?: unknown };
  if (typeof candidate.send !== "function") return undefined;
  return candidate as Eip5792Provider;
}

/**
 * Narrow an unknown value to a calls-status result with a string `status`.
 * @param value - The value returned by `wallet_getCallsStatus`.
 * @returns A calls-status object, or undefined when the shape is unexpected.
 */
function toCallsStatus(value: unknown): Eip5792CallsStatus | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as { status?: unknown };
  if (typeof candidate.status !== "string") return undefined;
  return candidate as Eip5792CallsStatus;
}

/**
 * Detect whether the wallet supports EIP-5792 atomic batching on the given chain.
 * Tolerates both `{ atomicBatch: true }` and `{ atomicBatch: { supported: true } }`
 * capability shapes. Any failure is treated as "unsupported" so callers fall back.
 * @param provider - The connected ethers provider.
 * @param chainId - The chain id to check capabilities for.
 * @returns True when `wallet_getCapabilities` advertises atomic-batch support.
 */
async function supportsAtomicBatch(
  provider: Provider,
  chainId: number,
): Promise<boolean> {
  const walletProvider = toEip5792Provider(provider);
  if (!walletProvider) return false;
  try {
    const raw = await walletProvider.send("wallet_getCapabilities", []);
    if (typeof raw !== "object" || raw === null) return false;
    const capabilities = raw as Record<
      string,
      { atomicBatch?: boolean | { supported?: boolean } }
    >;
    const chainCapabilities = capabilities[`0x${chainId.toString(16)}`];
    if (!chainCapabilities) return false;
    const atomicBatch = chainCapabilities.atomicBatch;
    if (atomicBatch === true) return true;
    return (
      typeof atomicBatch === "object" &&
      atomicBatch !== null &&
      atomicBatch.supported === true
    );
  } catch {
    return false;
  }
}

/**
 * Submit a batch of calls atomically via EIP-5792 `wallet_sendCalls`.
 * Returns null when the wallet rejects the send itself (safe to fall back),
 * or the bundle id when the batch was accepted and must be confirmed.
 * @param provider - The connected ethers provider.
 * @param from - The sender address.
 * @param chainId - The chain id the batch targets.
 * @param calls - The ordered calls to execute in one transaction.
 * @returns The bundle id, or null when nothing was submitted.
 */
async function submitAtomicBatch(
  provider: Provider,
  from: string,
  chainId: number,
  calls: Eip5792Call[],
): Promise<string | null> {
  const walletProvider = toEip5792Provider(provider);
  if (!walletProvider) return null;
  try {
    const result = await walletProvider.send("wallet_sendCalls", [
      {
        version: "1.0",
        chainId: `0x${chainId.toString(16)}`,
        from,
        calls,
      },
    ]);
    return typeof result === "string" ? result : null;
  } catch {
    return null;
  }
}

/**
 * Poll EIP-5792 `wallet_getCallsStatus` until the batch is confirmed.
 * @param provider - The connected ethers provider.
 * @param bundleId - The bundle id returned by `wallet_sendCalls`.
 * @throws If the batch fails, is rejected, or confirmation times out.
 */
async function confirmAtomicBatch(
  provider: Provider,
  bundleId: string,
): Promise<void> {
  const walletProvider = toEip5792Provider(provider);
  if (!walletProvider) {
    throw new Error("Wallet does not support EIP-5792 call status.");
  }
  const deadline = Date.now() + EIP5792_TIMEOUT_MS;
  let confirmed = false;
  while (!confirmed) {
    const status = toCallsStatus(
      await walletProvider.send("wallet_getCallsStatus", [bundleId]),
    );
    if (status?.status === "CONFIRMED") {
      confirmed = true;
    } else if (status?.status === "FAILED" || status?.status === "REJECTED") {
      throw new Error("Wallet rejected the batched donation.");
    } else {
      if (Date.now() >= deadline) {
        throw new Error("Batched donation confirmation timed out.");
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, EIP5792_STATUS_POLL_MS);
      });
    }
  }
}

/**
 * Attempt to submit approve + donate in a single EIP-5792 atomic batch.
 * Returns true only after the batch is confirmed; returns false when the
 * wallet does not support atomic batching or the batch was not submitted,
 * in which case the caller must fall back to the two-step approval flow.
 * @param provider - The connected ethers provider.
 * @param chainId - The connected chain id.
 * @param from - The donor address.
 * @param calls - The ordered approve (+reset) + donate calls.
 * @returns True when the batched donation was confirmed.
 */
export async function tryAtomicDonation(
  provider: Provider | null,
  chainId: number | null,
  from: string,
  calls: Eip5792Call[],
): Promise<boolean> {
  if (!provider) return false;
  const activeChainId = chainId ?? CHAIN_IDS.BASE;
  if (!(await supportsAtomicBatch(provider, activeChainId))) return false;
  const bundleId = await submitAtomicBatch(
    provider,
    from,
    activeChainId,
    calls,
  );
  if (bundleId === null) return false;
  await confirmAtomicBatch(provider, bundleId);
  return true;
}

/**
 * Approve exactly `amount` for `spender`, resetting a non-zero allowance to
 * zero first (required by Ethereum USDT). Reports progress via `setApproving`.
 * @param tokenContract - The ERC-20 contract instance.
 * @param spender - The address receiving the allowance.
 * @param amount - The exact allowance to grant.
 * @param needsResetToZero - Whether a prior non-zero allowance must be cleared.
 * @param setApproving - State setter for the approving indicator.
 */
export async function approveTokenExact(
  tokenContract: Contract,
  spender: string,
  amount: bigint,
  needsResetToZero: boolean,
  setApproving: (value: boolean) => void,
): Promise<void> {
  setApproving(true);
  try {
    if (needsResetToZero) {
      const resetTx = await tokenContract.approve(spender, 0n);
      await resetTx.wait();
    }
    const approveTx = await tokenContract.approve(spender, amount);
    await approveTx.wait();
  } finally {
    setApproving(false);
  }
}

/**
 * Encode a wrap call: deposit() on the wrapped-native token with native value.
 * @param wrappedContract - The wrapped-native token contract.
 * @param tokenAddress - The wrapped-native token address.
 * @param amount - Raw amount of native coin to wrap.
 * @returns The call for `wallet_sendCalls`.
 */
function buildWrapCall(
  wrappedContract: Contract,
  tokenAddress: string,
  amount: bigint,
): Eip5792Call {
  return {
    to: tokenAddress,
    data: wrappedContract.interface.encodeFunctionData("deposit", []),
    value: `0x${amount.toString(16)}`,
  };
}

/**
 * Encode the EIP-5792 batch: approve (with optional reset-to-zero) + donate.
 * @param tokenContract - The ERC-20 token contract.
 * @param donationContract - The donation contract.
 * @param tokenAddress - The token being donated.
 * @param donationContractAddress - The donation contract address.
 * @param charityAddress - The charity receiving the donation.
 * @param amount - The exact donation amount.
 * @param needsResetToZero - Whether to prepend an approve(0) reset call.
 * @returns The ordered calls for `wallet_sendCalls`.
 */
function buildAtomicBatchCalls(
  tokenContract: Contract,
  donationContract: Contract,
  tokenAddress: string,
  donationContractAddress: string,
  charityAddress: string,
  amount: bigint,
  needsResetToZero: boolean,
): Eip5792Call[] {
  const calls: Eip5792Call[] = [];
  if (needsResetToZero) {
    calls.push({
      to: tokenAddress,
      data: tokenContract.interface.encodeFunctionData("approve", [
        donationContractAddress,
        0n,
      ]),
      value: "0x0",
    });
  }
  calls.push({
    to: tokenAddress,
    data: tokenContract.interface.encodeFunctionData("approve", [
      donationContractAddress,
      amount,
    ]),
    value: "0x0",
  });
  calls.push({
    to: donationContractAddress,
    data: donationContract.interface.encodeFunctionData("processDonation", [
      charityAddress,
      tokenAddress,
      amount,
      0n,
    ]),
    value: "0x0",
  });
  return calls;
}

interface ValidatedDonationTargets {
  normalizedCharityAddress: string;
  normalizedTokenAddress: string;
}

/**
 * Validates and normalizes the charity and token addresses, verifying on-chain
 * charity registration before any wrap or approval occurs.
 * @param contract - Donation smart contract instance
 * @param charityAddress - Raw charity wallet address
 * @param type - Donation type (must be ERC20 token)
 * @param tokenAddress - ERC20 token address
 * @param chainId - Active EVM chain ID
 * @returns Normalized charity and token addresses
 */
async function validateDonationTargets(
  contract: Contract,
  charityAddress: string,
  type: DonationType,
  tokenAddress: string | undefined,
  chainId: number | null,
): Promise<ValidatedDonationTargets> {
  Logger.info("Validating charity address", {
    charityAddress,
    type: typeof charityAddress,
  });

  if (!charityAddress || typeof charityAddress !== "string") {
    throw new Error(`Invalid charity address: ${charityAddress}`);
  }

  if (!isAddress(charityAddress)) {
    throw new Error(`Invalid charity address format: ${charityAddress}`);
  }
  const normalizedCharityAddress = getAddress(charityAddress);

  // Stop before any approval or wrap if the contract would refuse this
  // charity on the connected chain (CharityNotRegistered / inactive).
  const registration = await checkCharityRegistration(
    contract,
    normalizedCharityAddress,
  );
  if (registration && !registration.ok) {
    const chainName = getEVMChainConfig(
      (chainId ?? CHAIN_IDS.BASE) as EVMChainId,
    )?.name;
    throw new Error(charityNotReadyMessage(registration.reason, chainName));
  }

  // The DurationDonation contract uses processDonation() for both native and ERC20
  // Native token support requires contract updates or a wrapper contract
  if (type === DonationType._NATIVE) {
    throw new Error(
      "Native token donations not yet supported. Please use ERC20 tokens.",
    );
  }

  if (!tokenAddress) {
    throw new Error("Token address is required for token donations");
  }

  if (!isAddress(tokenAddress)) {
    throw new Error("Invalid token address format");
  }

  return {
    normalizedCharityAddress,
    normalizedTokenAddress: getAddress(tokenAddress),
  };
}

interface PrepareDonationParams {
  tokenContract: Contract;
  donationContract: Contract;
  normalizedTokenAddress: string;
  donationContractAddress: string;
  normalizedCharityAddress: string;
  parsedAmount: bigint;
  currentAllowance: bigint;
  wrapNativeIfNeeded: boolean;
  provider: Provider | null;
  chainId: number | null;
  address: string;
  setWrapping: (value: boolean) => void;
  setApproving: (value: boolean) => void;
}

/**
 * Handles native-coin wrapping and ERC-20 approval, attempting an EIP-5792
 * atomic batch first and falling back to sequential wallet calls.
 * @param params - Preparation and contract parameters
 * @returns True if the donation itself was completed inside an atomic batch
 */
async function prepareOrBatchTokenDonation({
  tokenContract,
  donationContract,
  normalizedTokenAddress,
  donationContractAddress,
  normalizedCharityAddress,
  parsedAmount,
  currentAllowance,
  wrapNativeIfNeeded,
  provider,
  chainId,
  address,
  setWrapping,
  setApproving,
}: PrepareDonationParams): Promise<boolean> {
  // Donors see "ETH" for WETH: when their WETH balance is short, the
  // shortfall is wrapped from native ETH in a step they sign (deposit()).
  // What reaches the contract is always the wrapped token.
  const wrapAmount = wrapNativeIfNeeded
    ? await getRequiredWrapAmount(tokenContract, address, parsedAmount)
    : 0n;

  // Approval is only required when the allowance is insufficient. Exact-amount
  // approval is used (never MaxUint256) so the wallet only authorizes this
  // donation — a security improvement surfaced in the UI (MVP-SEC-04).
  const needsApproval = currentAllowance < parsedAmount;
  if (!needsApproval && wrapAmount === 0n) {
    return false;
  }

  // Ethereum USDT's `approve` reverts when changing a non-zero allowance to
  // another non-zero value, so reset to 0 first in that case.
  const needsResetToZero = needsApproval && currentAllowance > 0n;

  const donationCalls = buildAtomicBatchCalls(
    tokenContract,
    donationContract,
    normalizedTokenAddress,
    donationContractAddress,
    normalizedCharityAddress,
    parsedAmount,
    needsResetToZero,
  );
  const calls = [
    ...(wrapAmount > 0n
      ? [buildWrapCall(tokenContract, normalizedTokenAddress, wrapAmount)]
      : []),
    // Drop the approve call(s) when the allowance already covers the amount.
    ...(needsApproval ? donationCalls : donationCalls.slice(-1)),
  ];

  // Tier 1 (EIP-5792): approve and donate in a single atomic transaction.
  // Tier 2 (fallback): guided two-step approve → donate.
  const batched = await tryAtomicDonation(provider, chainId, address, calls);
  if (batched) {
    Logger.info("Batched approve + donate confirmed", {
      tokenAddress: normalizedTokenAddress,
      chainId: chainId ?? CHAIN_IDS.BASE,
    });
    return true;
  }

  await wrapNative(tokenContract, wrapAmount, setWrapping);
  if (needsApproval) {
    await approveTokenExact(
      tokenContract,
      donationContractAddress,
      parsedAmount,
      needsResetToZero,
      setApproving,
    );
  }
  return false;
}

/**
 * Donation hook for processing blockchain-based charitable donations and withdrawals
 * @function useDonation
 * @description Handles direct and equity pool donations using smart contracts on the blockchain.
 * Integrates with Sentry transaction tracking, supports native token donations, and provides
 * comprehensive error handling with withdrawal functionality for charities.
 * @returns {Object} Donation processing utilities and state
 * @returns {Function} returns.donate - Process donation: (params: DonationParams) => Promise<void>
 * @returns {Function} returns.withdraw - Process withdrawal: (amount: string) => Promise<string>
 * @returns {boolean} returns.loading - Loading state for donation/withdrawal operations
 * @returns {boolean} returns.approving - Loading state for the token-approval step
 * @returns {boolean} returns.wrapping - Loading state for the native-coin wrap step
 * @returns {string | null} returns.error - Error message or null if no error
 * @example
 * ```tsx
 * const { donate, withdraw, loading, approving, error } = useDonation();
 *
 * const handleDonation = async () => {
 *   try {
 *     await donate({
 *       charityAddress: '0x123...',
 *       amount: '0.1',
 *       type: DonationType.NATIVE,
 *       poolType: PoolType.DIRECT
 *     });
 *     console.log('Donation successful!');
 *   } catch (error) {
 *     // Error handling included in hook
 *   }
 * };
 * ```
 */
export function useDonation() {
  const { contract } = useContract("donation");
  const { address, signer, chainId, provider } = useWeb3();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [approving, setApproving] = useState(false);
  const [wrapping, setWrapping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Submits a donation to the specified charity via smart contract.
   * @param params - Donation parameters including charity address, amount, and type
   * @returns Promise that resolves when the donation transaction is confirmed
   */
  const donate = async ({
    charityAddress,
    amount,
    type,
    _tokenAddress,
    poolType = PoolType._DIRECT,
    wrapNativeIfNeeded = false,
  }: DonationParams) => {
    if (!contract || !address) {
      throw new Error("Contract or wallet not connected");
    }

    // Start Sentry transaction tracking
    const transaction = trackTransaction("donation", {
      amount,
      charityId: charityAddress,
      donationType: type,
      status: "started",
    });

    try {
      setLoading(true);
      setError(null);

      const { normalizedCharityAddress, normalizedTokenAddress } =
        await validateDonationTargets(
          contract,
          charityAddress,
          type,
          _tokenAddress,
          chainId,
        );

      // Get donation contract address for approval
      const donationContractAddress = getContractAddress(
        "DONATION",
        chainId ?? CHAIN_IDS.BASE,
      );

      // Check if we need to approve the token first
      if (!signer) {
        throw new Error("Wallet signer not available");
      }

      const tokenContract = new Contract(
        normalizedTokenAddress,
        wrapNativeIfNeeded ? [...ERC20_ABI, ...WRAPPED_NATIVE_ABI] : ERC20_ABI,
        signer,
      );

      // Read the token's decimals on-chain so 6-decimal stablecoins (USDC/USDT)
      // scale correctly instead of being parsed as 18-decimal amounts.
      const decimals = await tokenContract.decimals();
      const parsedAmount = parseUnits(amount, decimals);

      // Check current allowance
      const currentAllowance = await tokenContract.allowance(
        address,
        donationContractAddress,
      );

      Logger.info("Checking token allowance", {
        currentAllowance: currentAllowance.toString(),
        requiredAmount: parsedAmount.toString(),
        tokenAddress: normalizedTokenAddress,
        decimals: decimals.toString(),
      });

      const donationDone = await prepareOrBatchTokenDonation({
        tokenContract,
        donationContract: contract,
        normalizedTokenAddress,
        donationContractAddress,
        normalizedCharityAddress,
        parsedAmount,
        currentAllowance,
        wrapNativeIfNeeded,
        provider,
        chainId,
        address,
        setWrapping,
        setApproving,
      });

      // Skip the direct transfer when the atomic batch already executed it.
      if (!donationDone) {
        // Call processDonation(charity, token, charityAmount, platformTip)
        // For now, platformTip is 0 (no tip)
        const processDonationFunction = contract.getFunction("processDonation");
        const tx = await processDonationFunction(
          normalizedCharityAddress,
          normalizedTokenAddress,
          parsedAmount,
          0, // platformTip = 0 for now
        );
        await tx.wait();
      }

      Logger.info("Token donation successful", {
        amount,
        charity: charityAddress,
        tokenAddress: _tokenAddress,
        type: "token",
        poolType,
      });

      // Mark transaction as successful
      transaction.finish("ok");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to process donation";
      setError(message);
      showToast({ type: "error", title: "Donation failed", message });
      Logger.error("Donation failed", {
        error: err,
        amount,
        charity: charityAddress,
        type,
      });

      // Mark transaction as failed
      transaction.finish("error");

      throw err;
    } finally {
      setLoading(false);
    }
  };

  /**
   * Withdraws funds from the donation contract.
   * @param amount - Amount to withdraw as a string
   * @returns Promise that resolves when the withdrawal transaction is confirmed
   */
  const withdraw = async (amount: string) => {
    if (!contract || !address) {
      throw new Error("Contract or wallet not connected");
    }

    try {
      setLoading(true);
      setError(null);

      const parsedAmount = parseEther(amount);
      const withdrawFunction = contract.getFunction("withdraw");
      const tx = await withdrawFunction(parsedAmount);
      const receipt = await tx.wait();

      Logger.info("Withdrawal successful", {
        amount,
        txHash: receipt.hash,
      });

      return receipt.hash;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to process withdrawal";
      setError(message);
      Logger.error("Withdrawal failed", {
        error: err,
        amount,
      });
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return {
    donate,
    withdraw,
    loading,
    approving,
    wrapping,
    error,
  };
}
