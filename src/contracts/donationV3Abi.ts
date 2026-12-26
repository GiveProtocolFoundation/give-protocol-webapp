/**
 * The parts of DonationV3 the app uses, from give-protocol-contracts
 * (contracts/DonationV3.sol).
 *
 * DonationV3 overloads its donation functions (with and without a cause id),
 * and ethers refuses to look an overloaded function up by name alone. Only the
 * versions with a cause id are listed here, so the names stay unambiguous.
 */
export const DONATION_V3_ABI = [
  "function processDonation(address charity, address token, uint256 charityAmount, uint256 platformTip, bytes32 causeId)",
  "function donateNative(address charity, uint256 platformTip, bytes32 causeId) payable",
  "function tokenConfigs(address token) view returns (bool enabled, uint256 perTxCap, uint256 dailyCap, uint256 dailyWindowStart, uint256 dailyVolume, uint256 minDonation)",
  "function getCharityInfo(address charityAddress) view returns (bool isRegistered, address walletAddress, uint256 totalReceived, bool isActive)",
  "function charityRegistry() view returns (address)",
  "function giveProtocolTreasury() view returns (address)",
  "function platformFeeRate() view returns (uint256)",
  "function paused() view returns (bool)",
  "function owner() view returns (address)",
  "event DonationProcessed(address indexed donor, address indexed charity, address token, uint256 charityAmount, uint256 platformTip, uint256 totalTaxDeductible, uint256 timestamp, bytes32 donationId, bytes32 indexed causeId)",
  "error CharityNotRegistered(address charity)",
  "error CharityNotActive(address charity)",
  "error InvalidAmount(uint256 amount, string reason)",
  "error TokenNotAllowed(address token)",
  "error ExceedsPerTxCap(address token, uint256 amount, uint256 cap)",
  "error ExceedsDailyCap(address token, uint256 amount, uint256 dailyVolume, uint256 cap)",
  "error EnforcedPause()",
  "error ReentrancyGuardReentrantCall()",
  "error SafeERC20FailedOperation(address token)",
];
