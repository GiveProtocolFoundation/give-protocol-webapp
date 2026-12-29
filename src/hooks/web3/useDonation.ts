import { assertPayoutWalletOnChain } from "@/utils/payoutWallet";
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
  ZeroAddress,
  type ContractRunner,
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
import { toTokenDecimal } from "@/utils/donationV3";
import {
  BATCH_DECLINED_MESSAGE,
  BATCH_UNCERTAIN_MESSAGE,
  classifyBatchFailure,
} from "@/utils/walletBatchError";
import {
  GENERAL_CAUSE_ID,
  assertDonationV3Accepts,
  encodeDonationV3,
  sendDonationV3,
  type DonationV3Request,
} from "./donationV3Flow";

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
  _NATIVE = "native", // Native coin (ETH, POL, AVAX); needs DonationV3
  _TOKEN = "token",
}

export enum PoolType {
  _DIRECT = "direct", // Prefixed with _ as currently unused
  _EQUITY = "equity", // Prefixed with _ as currently unused
}

interface DonationParams {
  charityAddress: string;
  amount: string;
  type: DonationType;
  _tokenAddress?: string;
  /** Currency symbol, for messages to the donor */
  tokenSymbol?: string;
  /** bytes32 cause id recorded by DonationV3; omit for a general donation */
  causeId?: string;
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
  status?: string | number;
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
 * Narrow an unknown value to a calls-status result with a `status`: text in
 * the first version of EIP-5792, a number in the final one.
 * @param value - The value returned by `wallet_getCallsStatus`.
 * @returns A calls-status object, or undefined when the shape is unexpected.
 */
function toCallsStatus(value: unknown): Eip5792CallsStatus | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const candidate = value as { status?: unknown };
  if (
    typeof candidate.status !== "string" &&
    typeof candidate.status !== "number"
  ) {
    return undefined;
  }
  return candidate as Eip5792CallsStatus;
}

/**
 * Read the bundle id: plain text in the first version of EIP-5792, an object
 * with an `id` in the final one.
 * @param result - The value returned by `wallet_sendCalls`.
 * @returns The bundle id, or undefined when the shape is unexpected.
 */
function toBundleId(result: unknown): string | undefined {
  const id =
    typeof result === "object" && result !== null
      ? (result as { id?: unknown }).id
      : result;
  return typeof id === "string" ? id : undefined;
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
 * Returns null only when the wallet says it cannot batch (safe to fall back),
 * or the bundle id when the batch was accepted and must be confirmed.
 * @param provider - The connected ethers provider.
 * @param from - The sender address.
 * @param chainId - The chain id the batch targets.
 * @param calls - The ordered calls to execute in one transaction.
 * @returns The bundle id, or null when the wallet cannot batch.
 * @throws When the donor declines, or when the batch may have been sent.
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
    const bundleId = toBundleId(result);
    if (bundleId) return bundleId;
  } catch (err) {
    const failure = classifyBatchFailure(err);
    if (failure === "cannotBatch") return null;
    if (failure === "declined") throw new Error(BATCH_DECLINED_MESSAGE);
  }
  // The wallet failed unclearly, or gave no id to follow the batch with
  throw new Error(BATCH_UNCERTAIN_MESSAGE);
}

/**
 * Whether a batch status is a final failure, in either EIP-5792 format.
 * @param status - Status from `wallet_getCallsStatus`.
 * @returns True when the batch did not go through.
 */
function isFailedStatus(status: string | number | undefined): boolean {
  if (typeof status === "number") return status >= 400;
  return status === "FAILED" || status === "REJECTED";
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
    )?.status;
    if (status === "CONFIRMED" || status === 200) {
      confirmed = true;
    } else if (isFailedStatus(status)) {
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
 * wallet does not support atomic batching,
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
 * @param tokenAddress - The token being donated.
 * @param donationContractAddress - The donation contract address.
 * @param donationData - Encoded call to the donation contract.
 * @param amount - The exact donation amount.
 * @param needsResetToZero - Whether to prepend an approve(0) reset call.
 * @returns The ordered calls for `wallet_sendCalls`.
 */
function buildAtomicBatchCalls(
  tokenContract: Contract,
  tokenAddress: string,
  donationContractAddress: string,
  donationData: string,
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
    data: donationData,
    value: "0x0",
  });
  return calls;
}

/**
 * Name of the connected network.
 * @param chainId - Active EVM chain ID
 * @returns The network's name, if known
 */
function getChainName(chainId: number | null): string | undefined {
  return getEVMChainConfig((chainId ?? CHAIN_IDS.BASE) as EVMChainId)?.name;
}

/**
 * Validates and normalizes the charity address, verifying on-chain charity
 * registration before any wrap or approval occurs. DonationV3 answers the same
 * question from the separate CharityRegistry.
 * @param contract - Donation smart contract instance
 * @param charityAddress - Raw charity wallet address
 * @param chainId - Active EVM chain ID
 * @returns Normalized charity address
 */
async function validateCharity(
  contract: Contract,
  charityAddress: string,
  chainId: number | null,
): Promise<string> {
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
    throw new Error(
      charityNotReadyMessage(registration.reason, getChainName(chainId)),
    );
  }

  return normalizedCharityAddress;
}

/**
 * Works out which token address the donation uses. The native coin has no
 * token contract: DonationV3 knows it as the zero address, and the current
 * DurationDonation contract does not take it.
 * @param type - Donation type
 * @param tokenAddress - ERC20 token address
 * @param isV3 - Whether the chain uses DonationV3
 * @returns Normalized token address, or the zero address for the native coin
 */
function resolveTokenAddress(
  type: DonationType,
  tokenAddress: string | undefined,
  isV3: boolean,
): string {
  if (type === DonationType._NATIVE) {
    if (isV3) return ZeroAddress;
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

  return getAddress(tokenAddress);
}

interface PrepareDonationParams {
  tokenContract: Contract;
  normalizedTokenAddress: string;
  donationContractAddress: string;
  /** Encoded call to the donation contract */
  donationData: string;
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
  normalizedTokenAddress,
  donationContractAddress,
  donationData,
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
    normalizedTokenAddress,
    donationContractAddress,
    donationData,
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

interface TokenDonationParams {
  contract: Contract;
  charityAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  causeId: string;
  amount: string;
  isV3: boolean;
  wrapNativeIfNeeded: boolean;
  signer: ContractRunner;
  provider: Provider | null;
  chainId: number | null;
  address: string;
  setWrapping: (value: boolean) => void;
  setApproving: (value: boolean) => void;
}

/**
 * Donate an ERC-20 token: wrap and approve as needed, then donate, in one
 * atomic batch where the wallet supports it.
 * @param params - Validated addresses, amount and wallet handles
 */
async function donateToken({
  contract,
  charityAddress,
  tokenAddress,
  tokenSymbol,
  causeId,
  amount,
  isV3,
  wrapNativeIfNeeded,
  signer,
  provider,
  chainId,
  address,
  setWrapping,
  setApproving,
}: TokenDonationParams): Promise<void> {
  // The spender must be the contract the donation is sent to
  const donationContractAddress = isV3
    ? await contract.getAddress()
    : getContractAddress("DONATION", chainId ?? CHAIN_IDS.BASE);

  const tokenContract = new Contract(
    tokenAddress,
    wrapNativeIfNeeded ? [...ERC20_ABI, ...WRAPPED_NATIVE_ABI] : ERC20_ABI,
    signer,
  );

  // Read the token's decimals on-chain so 6-decimal stablecoins (USDC/USDT)
  // scale correctly instead of being parsed as 18-decimal amounts.
  const decimals = Number(await tokenContract.decimals());
  const parsedAmount = parseUnits(toTokenDecimal(amount, decimals), decimals);
  if (parsedAmount === 0n) {
    throw new Error(`This amount is too small to send in ${tokenSymbol}.`);
  }

  const request: DonationV3Request = {
    contract,
    charityAddress,
    tokenAddress,
    amount: parsedAmount,
    causeId,
    token: { symbol: tokenSymbol, decimals },
    chainName: getChainName(chainId),
  };
  if (isV3) await assertDonationV3Accepts(request);

  // Check current allowance
  const currentAllowance = await tokenContract.allowance(
    address,
    donationContractAddress,
  );

  Logger.info("Checking token allowance", {
    currentAllowance: currentAllowance.toString(),
    requiredAmount: parsedAmount.toString(),
    tokenAddress,
    decimals,
  });

  const donationData = isV3
    ? encodeDonationV3(request)
    : contract.interface.encodeFunctionData("processDonation", [
        charityAddress,
        tokenAddress,
        parsedAmount,
        0n,
      ]);

  const donationDone = await prepareOrBatchTokenDonation({
    tokenContract,
    normalizedTokenAddress: tokenAddress,
    donationContractAddress,
    donationData,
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
  if (donationDone) return;

  if (isV3) {
    await sendDonationV3(request);
    return;
  }

  // Call processDonation(charity, token, charityAmount, platformTip)
  // For now, platformTip is 0 (no tip)
  const processDonationFunction = contract.getFunction("processDonation");
  const tx = await processDonationFunction(
    charityAddress,
    tokenAddress,
    parsedAmount,
    0, // platformTip = 0 for now
  );
  await tx.wait();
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
  const { contract, deployment } = useContract("donation");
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
    tokenSymbol = "This currency",
    causeId = GENERAL_CAUSE_ID,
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

      // The contract loads shortly after a network change; never donate
      // through the previous network's contract.
      if (deployment && deployment.chainId !== chainId) {
        throw new Error(
          "Your wallet just changed network. Please try again in a moment.",
        );
      }
      const isV3 = deployment?.version === "v3";

      const normalizedCharityAddress = await validateCharity(
        contract,
        charityAddress,
        chainId,
      );
      const tokenAddress = resolveTokenAddress(type, _tokenAddress, isV3);

      if (!signer) {
        throw new Error("Wallet signer not available");
      }

      if (provider) {
        await assertPayoutWalletOnChain(
          normalizedCharityAddress,
          provider,
          getChainName(chainId),
        );
      }

      if (tokenAddress === ZeroAddress) {
        const request: DonationV3Request = {
          contract,
          charityAddress: normalizedCharityAddress,
          tokenAddress,
          amount: parseEther(toTokenDecimal(amount, 18)),
          causeId,
          token: { symbol: tokenSymbol, decimals: 18 },
          chainName: getChainName(chainId),
        };
        await assertDonationV3Accepts(request);
        await sendDonationV3(request);
      } else {
        await donateToken({
          contract,
          charityAddress: normalizedCharityAddress,
          tokenAddress,
          tokenSymbol,
          causeId,
          amount,
          isV3,
          wrapNativeIfNeeded,
          signer,
          provider,
          chainId,
          address,
          setWrapping,
          setApproving,
        });
      }

      Logger.info("Donation successful", {
        amount,
        charity: charityAddress,
        tokenAddress,
        type,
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
