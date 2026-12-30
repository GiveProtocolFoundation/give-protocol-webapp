import { useState, useEffect, useCallback, useRef } from "react";
import { Contract, type InterfaceAbi } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";
import { Logger } from "@/utils/logger";
import {
  getDonationDeployment,
  type ChainId,
  type DonationContractVersion,
  type DonationDeployment,
} from "@/config/contracts";
import DurationDonationABI from "@/contracts/DurationDonation.sol/DurationDonation.json";
import { DONATION_V3_ABI } from "@/contracts/donationV3Abi";

const DONATION_ABIS: Record<DonationContractVersion, InterfaceAbi> = {
  legacy: DurationDonationABI.abi,
  v3: DONATION_V3_ABI,
};

type ContractType = "donation";

interface ContractConfig {
  maxRetries?: number;
  retryDelay?: number;
  fallbackRPCs?: string[];
}

const DEFAULT_CONFIG: ContractConfig = {
  maxRetries: 3,
  retryDelay: 1000,
  fallbackRPCs: [
    "https://mainnet.base.org",
    "https://base.publicnode.com",
    "https://base.llamarpc.com",
  ],
};

/**
 * Hook for interacting with blockchain smart contracts
 * Handles contract initialization, connection retries, and fallback RPC endpoints
 * @param contractType - The type of contract to connect to ('donation')
 * @param config - Optional configuration for retry logic and fallback RPCs
 * @returns Object containing contract instance, the deployment it points at
 *   (version, address and chain), connection state, and error information
 */
export function useContract(
  contractType: ContractType,
  config: ContractConfig = DEFAULT_CONFIG,
) {
  const { provider, signer, chainId } = useWeb3();
  const [contract, setContract] = useState<Contract | null>(null);
  const [deployment, setDeployment] = useState<DonationDeployment | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  // Counts wallet and network changes, so an answer for an earlier one is dropped
  const connectionRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>();

  const initializeContract = useCallback(async () => {
    if (!provider || !chainId) return;
    const connection = connectionRef.current;

    try {
      const current = getDonationDeployment(chainId as ChainId);
      if (!current) {
        // Drop the contract of the network the donor came from
        setContract(null);
        setDeployment(null);
        setError(new Error("This network does not take donations yet"));
        return;
      }
      const { address, version } = current;

      const abi = DONATION_ABIS[version];

      // Validate ABI
      if (!abi || !Array.isArray(abi)) {
        throw new Error(`Invalid ABI for ${contractType} contract`);
      }

      // Create contract instance with signer for write operations, fallback to provider for read-only
      const contractRunner = signer || provider;
      const contract = new Contract(address, abi, contractRunner);

      // Check if contract is deployed - but don't throw if not in development
      const code = await provider.getCode(address);
      if (connection !== connectionRef.current) return;
      if (code === "0x" && import.meta.env.PROD) {
        throw new Error(`Contract not deployed at ${address}`);
      }

      setContract(contract);
      setDeployment(current);
      setError(null);
      setRetryCount(0);

      Logger.info(`${contractType} contract initialized`, {
        address,
        version,
        chainId,
      });
    } catch (err) {
      if (connection !== connectionRef.current) return;
      const message =
        err instanceof Error ? err.message : "Failed to initialize contract";

      // In development, just log a warning
      if (!import.meta.env.PROD) {
        Logger.warn("Contract initialization failed (development)", {
          error: err,
          contractType,
          retryCount,
        });
        return;
      }

      setError(new Error(message));
      Logger.error(`Failed to initialize ${contractType} contract`, {
        error: err,
      });

      // Attempt retry with fallback RPC
      const maxRetries = config.maxRetries ?? DEFAULT_CONFIG.maxRetries ?? 3;
      const retryDelay = config.retryDelay ?? DEFAULT_CONFIG.retryDelay ?? 1000;
      if (retryCount < maxRetries) {
        const delay = retryDelay * Math.pow(2, retryCount);
        setRetryCount((prev) => prev + 1);
        retryTimerRef.current = setTimeout(() => {
          const fallbackRPCs = DEFAULT_CONFIG.fallbackRPCs ?? [];
          const fallbackRPC =
            config.fallbackRPCs?.[retryCount] || fallbackRPCs[retryCount];
          if (fallbackRPC && provider) {
            // Note: This approach needs to be updated as provider.url is not directly accessible in ethers v6
            // This is a placeholder for the actual implementation
            initializeContract();
          }
        }, delay);
      }
    }
  }, [provider, signer, chainId, contractType, config, retryCount]);

  useEffect(() => {
    initializeContract();
    return () => {
      connectionRef.current += 1;
      clearTimeout(retryTimerRef.current);
    };
  }, [initializeContract]);

  // Never hand out the contract of a network the wallet has left
  const isCurrent = Boolean(provider) && deployment?.chainId === chainId;
  const currentContract = isCurrent ? contract : null;

  const validateTransaction = useCallback(
    async (method: string, args: unknown[]): Promise<boolean> => {
      if (!currentContract) return false;

      try {
        // Estimate gas to validate transaction
        // Note: In ethers v6, the syntax for estimating gas has changed
        const gasEstimate = await currentContract
          .getFunction(method)
          .estimateGas(...args);

        // Check if gas estimate is reasonable
        const maxGas = 1000000n; // 1M gas units
        if (gasEstimate > maxGas) {
          throw new Error("Transaction would require too much gas");
        }

        return true;
      } catch (error) {
        Logger.error("Transaction validation failed", {
          contract: contractType,
          method,
          args,
          error,
        });
        return false;
      }
    },
    [currentContract, contractType],
  );

  return {
    contract: currentContract,
    deployment: isCurrent ? deployment : null,
    error,
    validateTransaction,
    retryCount,
  };
}
