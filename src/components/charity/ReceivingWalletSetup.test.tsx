import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useCharityWallets } from "@/hooks/useCharityWallets";
import type { CharityWallet } from "@/types/charityWallet";
import { ReceivingWalletSetup } from "./ReceivingWalletSetup";

// useCharityWallets is mocked globally via moduleNameMapper → useCharityWalletsMock.js
const mockedUseCharityWallets = jest.mocked(useCharityWallets);

const CHARITY_ID = "charity-profile-001";

const mockFetchWallets = jest.fn();
const mockSetPrimary = jest.fn();
const mockDeleteWallet = jest.fn();
const mockRecordTestTransaction = jest.fn();
const mockConfirmTestTransaction = jest.fn();
const mockMarkOfficial = jest.fn();

const mockEoaWallet: CharityWallet = {
  id: "wallet-001",
  charity_profile_id: CHARITY_ID,
  wallet_address: "0xABCDEF1234567890abcdef1234567890ABCDEF12",
  chain_id: 8453,
  wallet_type: "eoa" as const,
  signer_count: null,
  signer_threshold: null,
  custodian_name: null,
  custodian_attestation_doc_url: null,
  proof_of_control_signature: "0xsig",
  proof_of_control_message: "Verify wallet",
  proof_of_control_verified_at: "2026-05-27T00:00:00Z",
  risk_acknowledgment_at: "2026-05-27T00:00:00Z",
  risk_acknowledgment_user_id: "user-001",
  is_primary: true,
  onboarding_status: "pending",
  test_transaction_hash: null,
  test_transaction_amount: null,
  test_transaction_token_address: null,
  test_transaction_confirmed_at: null,
  created_at: "2026-05-27T00:00:00Z",
  updated_at: "2026-05-27T00:00:00Z",
};

const mockSafeWallet: CharityWallet = {
  ...mockEoaWallet,
  id: "wallet-002",
  wallet_type: "safe" as const,
  signer_count: 3,
  signer_threshold: 2,
  is_primary: false,
  onboarding_status: "official",
  risk_acknowledgment_at: null,
  risk_acknowledgment_user_id: null,
};

/** Helper to build a default useCharityWallets mock return value. */
function makeHookValue(
  overrides: Partial<ReturnType<typeof useCharityWallets>> = {},
): ReturnType<typeof useCharityWallets> {
  return {
    wallets: [],
    loading: false,
    error: null,
    fetchWallets: mockFetchWallets,
    fetchPrimaryWallet: jest.fn(),
    addVerifiedWallet: jest.fn(),
    addInstitutionalWallet: jest.fn(),
    setPrimary: mockSetPrimary,
    deleteWallet: mockDeleteWallet,
    recordTestTransaction: mockRecordTestTransaction,
    confirmTestTransaction: mockConfirmTestTransaction,
    markOfficial: mockMarkOfficial,
    ...overrides,
  };
}

describe("ReceivingWalletSetup", () => {
  beforeEach(() => {
    mockFetchWallets.mockReset();
    mockSetPrimary.mockReset();
    mockDeleteWallet.mockReset();
    mockRecordTestTransaction.mockReset();
    mockConfirmTestTransaction.mockReset();
    mockMarkOfficial.mockReset();
    mockFetchWallets.mockResolvedValue([]);
    mockedUseCharityWallets.mockReturnValue(makeHookValue());
  });

  it("renders the chooser when no wallets exist", () => {
    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);

    expect(
      screen.getByText("Set up your receiving wallet"),
    ).toBeInTheDocument();
    expect(screen.getByText("Multisig Safe")).toBeInTheDocument();
    expect(screen.getByText("Institutional Custody")).toBeInTheDocument();
    expect(screen.getByText("Single Signer (EOA)")).toBeInTheDocument();
  });

  it("calls fetchWallets on mount", () => {
    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    expect(mockFetchWallets).toHaveBeenCalledWith(CHARITY_ID);
  });

  it("renders wallet cards when wallets exist", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet, mockSafeWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);

    expect(screen.getByText("Receiving wallets")).toBeInTheDocument();
    expect(screen.getByText("Single Signer (EOA)")).toBeInTheDocument();
    expect(screen.getByText("Multisig (Safe)")).toBeInTheDocument();
    expect(screen.getByText("Primary")).toBeInTheDocument();
    expect(screen.getByText("Signers: 2/3")).toBeInTheDocument();
  });

  it("shows the three path chooser cards with correct labels", () => {
    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);

    expect(screen.getByText("Recommended")).toBeInTheDocument();
    expect(
      screen.getByText(/Multiple signers required for every transaction/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Managed by a qualified custodian/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A standard wallet controlled by one private key/),
    ).toBeInTheDocument();
  });

  it("renders loading skeleton when loading with no wallets", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [],
      loading: true,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    const { container } = render(
      <ReceivingWalletSetup charityProfileId={CHARITY_ID} />,
    );
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("shows error message when error exists", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [],
      loading: false,
      error: "Something went wrong",
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });

  it("shows Add another button in wallet list view", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    expect(screen.getByText("Add another")).toBeInTheDocument();
  });

  it("does not show delete/primary buttons for primary wallet", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    expect(screen.queryByLabelText("Make primary")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Remove wallet")).not.toBeInTheDocument();
  });

  it("shows delete and primary buttons for non-primary wallets", () => {
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet, mockSafeWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    expect(screen.getByLabelText("Make primary")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove wallet")).toBeInTheDocument();
  });

  it("calls setPrimary when Make primary is clicked", async () => {
    mockSetPrimary.mockResolvedValue(true);
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet, mockSafeWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    fireEvent.click(screen.getByLabelText("Make primary"));

    await waitFor(() => {
      expect(mockSetPrimary).toHaveBeenCalledWith("wallet-002");
    });
  });

  it("calls deleteWallet when Remove is clicked", async () => {
    mockDeleteWallet.mockResolvedValue(true);
    mockedUseCharityWallets.mockReturnValue({
      wallets: [mockEoaWallet, mockSafeWallet],
      loading: false,
      error: null,
      fetchWallets: mockFetchWallets,
      fetchPrimaryWallet: jest.fn(),
      addVerifiedWallet: jest.fn(),
      addInstitutionalWallet: jest.fn(),
      setPrimary: mockSetPrimary,
      deleteWallet: mockDeleteWallet,
    });

    render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
    fireEvent.click(screen.getByLabelText("Remove wallet"));

    await waitFor(() => {
      expect(mockDeleteWallet).toHaveBeenCalledWith("wallet-002");
    });
  });

  describe("onboarding lifecycle", () => {
    it.each([
      ["pending", "Pending"],
      ["test_transaction_sent", "Test transaction sent"],
      ["test_transaction_confirmed", "Test transaction confirmed"],
      ["official", "Official"],
    ] as const)(
      "renders the %s onboarding status badge",
      (status, expectedLabel) => {
        mockedUseCharityWallets.mockReturnValue(
          makeHookValue({
            wallets: [{ ...mockEoaWallet, onboarding_status: status }],
          }),
        );

        render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
        expect(screen.getByText(expectedLabel)).toBeInTheDocument();
      },
    );

    it("records a test transaction for a pending wallet", async () => {
      mockRecordTestTransaction.mockResolvedValue(true);
      mockedUseCharityWallets.mockReturnValue(
        makeHookValue({
          wallets: [{ ...mockEoaWallet, onboarding_status: "pending" }],
        }),
      );

      render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
      fireEvent.click(
        screen.getByRole("button", { name: "Record test transaction" }),
      );

      fireEvent.change(screen.getByLabelText("Transaction hash"), {
        target: { value: "0x1234abcd" },
      });
      fireEvent.change(screen.getByLabelText("Amount"), {
        target: { value: "1.00" },
      });
      fireEvent.change(screen.getByLabelText("Token address"), {
        target: { value: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Save test transaction" }),
      );

      await waitFor(() => {
        expect(mockRecordTestTransaction).toHaveBeenCalledWith("wallet-001", {
          txHash: "0x1234abcd",
          amount: "1.00",
          tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        });
      });
    });

    it("confirms a sent test transaction", async () => {
      mockConfirmTestTransaction.mockResolvedValue(true);
      mockedUseCharityWallets.mockReturnValue(
        makeHookValue({
          wallets: [
            { ...mockEoaWallet, onboarding_status: "test_transaction_sent" },
          ],
        }),
      );

      render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
      fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

      await waitFor(() => {
        expect(mockConfirmTestTransaction).toHaveBeenCalledWith("wallet-001");
      });
    });

    it("marks a confirmed wallet as official", async () => {
      mockMarkOfficial.mockResolvedValue(true);
      mockedUseCharityWallets.mockReturnValue(
        makeHookValue({
          wallets: [
            {
              ...mockEoaWallet,
              onboarding_status: "test_transaction_confirmed",
            },
          ],
        }),
      );

      render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
      fireEvent.click(screen.getByRole("button", { name: "Mark official" }));

      await waitFor(() => {
        expect(mockMarkOfficial).toHaveBeenCalledWith("wallet-001");
      });
    });

    it("shows no onboarding actions once a wallet is official", () => {
      mockedUseCharityWallets.mockReturnValue(
        makeHookValue({
          wallets: [{ ...mockEoaWallet, onboarding_status: "official" }],
        }),
      );

      render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);

      expect(
        screen.queryByRole("button", { name: "Record test transaction" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Confirm" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Mark official" }),
      ).not.toBeInTheDocument();
    });

    it("hides Make primary for non-official wallets", () => {
      mockedUseCharityWallets.mockReturnValue(
        makeHookValue({
          wallets: [
            {
              ...mockSafeWallet,
              is_primary: false,
              onboarding_status: "pending",
            },
          ],
        }),
      );

      render(<ReceivingWalletSetup charityProfileId={CHARITY_ID} />);
      expect(
        screen.queryByRole("button", { name: "Make primary" }),
      ).not.toBeInTheDocument();
    });
  });
});
