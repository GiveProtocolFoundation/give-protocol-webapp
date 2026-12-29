/**
 * What the scheduled gift form asks the donor's wallet to sign.
 */
import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ethers } from "ethers";
import { useWeb3 } from "@/contexts/Web3Context";
import { tryGetContractAddress } from "@/config/contracts";
import { getERC20TokensForChain } from "@/config/tokens";
import { priceFeedService } from "@/services/priceFeed";

jest.unstable_mockModule("@/hooks/web3/useDonationBalance", () => ({
  /** A donor with plenty of balance. */
  useDonationBalance: () => ({
    balance: 1000,
    tokenBalance: 1000,
    nativeBalance: null,
    gasReserve: 0,
    canWrapNative: false,
    isLoading: false,
  }),
}));
const { ScheduledDonationForm } = await import("../ScheduledDonationForm");

const POLYGON = 137;
const CHARITY = "0x3333333333333333333333333333333333333333";
const DISTRIBUTION = "0x2222222222222222222222222222222222222222";
const [TOKEN] = getERC20TokensForChain(POLYGON);

const approve = jest.fn(() =>
  Promise.resolve({ wait: () => Promise.resolve({}) }),
);
const createSchedule = jest.fn(() =>
  Promise.resolve({
    wait: () => Promise.resolve({ hash: "0xHash", gasUsed: 1n, gasPrice: 1n }),
  }),
);
const getCode = jest.fn<() => Promise<string>>();

/**
 * Fill in the form and submit it.
 * @param amount - Token amount to give
 */
function submitGift(amount: string): void {
  render(
    <ScheduledDonationForm charityAddress={CHARITY} charityName="Charity" />,
  );
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Donation Amount"), {
    target: { value: amount },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Schedule Recurring Donation" }),
  );
}

beforeEach(() => {
  approve.mockClear();
  createSchedule.mockClear();
  getCode.mockResolvedValue("0x6080");
  jest.mocked(tryGetContractAddress).mockClear();
  jest.mocked(tryGetContractAddress).mockReturnValue(DISTRIBUTION);
  jest.spyOn(priceFeedService, "getTokenPrices").mockResolvedValue({
    [TOKEN.coingeckoId]: 2000,
  });
  jest.mocked(ethers.Contract).mockImplementation(
    () =>
      ({
        paused: () => Promise.resolve(false),
        verifiedCharities: () => Promise.resolve(true),
        allowance: () => Promise.resolve(0n),
        approve,
        createSchedule,
      }) as unknown as InstanceType<typeof ethers.Contract>,
  );
  jest.mocked(useWeb3).mockReturnValue({
    isConnected: true,
    chainId: POLYGON,
    address: "0x1111111111111111111111111111111111111111",
    provider: {
      getCode,
      getNetwork: () => Promise.resolve({ chainId: 137n }),
      getSigner: () => Promise.resolve({}),
    },
    connect: jest.fn(),
  } as unknown as ReturnType<typeof useWeb3>);
});

describe("ScheduledDonationForm", () => {
  it("approves the exact amount for the connected chain's contract", async () => {
    submitGift("1");
    await waitFor(() => expect(createSchedule).toHaveBeenCalled());

    expect(tryGetContractAddress).toHaveBeenCalledWith("DISTRIBUTION", POLYGON);
    expect(approve.mock.calls).toEqual([[DISTRIBUTION, 10n ** 18n]]);
    expect(createSchedule).toHaveBeenCalledWith(
      CHARITY,
      TOKEN.address,
      10n ** 18n,
      12,
      200_000_000_000n,
    );
    expect(priceFeedService.getTokenPrices).toHaveBeenCalledWith(
      [TOKEN.coingeckoId],
      "usd",
    );
    const link = await screen.findByRole("link", { name: /View on Explorer/ });
    expect(link.getAttribute("href")).toBe("https://polygonscan.com/tx/0xHash");
  });

  it("asks for no approval where the contract is not deployed", async () => {
    getCode.mockResolvedValue("0x");
    submitGift("1");
    await screen.findByText(/aren't available on Polygon yet/);
    expect(approve).not.toHaveBeenCalled();
    expect(createSchedule).not.toHaveBeenCalled();
  });

  it("asks for no approval when the gift is under $10", async () => {
    submitGift("0.004");
    await screen.findByText(/at least \$10 USD/);
    expect(approve).not.toHaveBeenCalled();
  });
});
