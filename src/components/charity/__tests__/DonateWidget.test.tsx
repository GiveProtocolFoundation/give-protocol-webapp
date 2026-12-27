import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DonateWidget } from "../DonateWidget";

// Card, Button, DonationModal, and all contexts are mocked via moduleNameMapper

const defaultProps = {
  ein: "12-3456789",
  charityName: "Test Charity",
  walletAddress: "0x1234567890abcdef1234567890abcdef12345678",
  charityId: "charity-1",
  mode: "sidebar" as const,
  isVerified: false,
};

const renderWidget = (props = defaultProps) =>
  render(
    <MemoryRouter>
      <DonateWidget {...props} />
    </MemoryRouter>,
  );

describe("DonateWidget", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Sidebar mode rendering", () => {
    it("renders the charity name in the heading", () => {
      renderWidget();
      expect(screen.getByText("Support Test Charity")).toBeInTheDocument();
    });

    it("renders the Card wrapper in sidebar mode", () => {
      renderWidget();
      expect(screen.getByTestId("card")).toBeInTheDocument();
    });

    it("renders a single Donate button", () => {
      renderWidget();
      expect(screen.getByText("Donate")).toBeInTheDocument();
    });

    it("renders fee disclosure text", () => {
      renderWidget();
      expect(
        screen.getByText(
          "0.5% platform fee on direct donations. Network gas fees apply.",
        ),
      ).toBeInTheDocument();
    });
  });

  describe("Modal mode rendering", () => {
    it("does not render Card wrapper in modal mode", () => {
      renderWidget({ ...defaultProps, mode: "modal" });
      expect(screen.queryByTestId("card")).not.toBeInTheDocument();
    });

    it("does not render charity name heading in modal mode", () => {
      renderWidget({ ...defaultProps, mode: "modal" });
      expect(
        screen.queryByText("Support Test Charity"),
      ).not.toBeInTheDocument();
    });

    it("still renders the Donate button in modal mode", () => {
      renderWidget({ ...defaultProps, mode: "modal" });
      expect(screen.getByText("Donate")).toBeInTheDocument();
    });
  });

  describe("No-wallet card-only state", () => {
    it("renders card-first layout without warning banner when charity has no wallet and no designation status", () => {
      renderWidget({ ...defaultProps, walletAddress: null });
      expect(
        screen.queryByText(/Wallet donations aren.t available/),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Donate by Card" }),
      ).not.toBeDisabled();
      const walletButton = screen.getByRole("button", {
        name: /Donate with Wallet/,
      });
      expect(walletButton).toBeDisabled();
      expect(walletButton).toHaveClass("cursor-not-allowed");
      expect(screen.getByText("Not yet enabled")).toBeInTheDocument();
      expect(
        screen.getByText(
          "This charity hasn't connected a crypto wallet yet. Your gift is processed securely and receives an instant tax receipt.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "0.5% platform fee · Standard card processing fees apply.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Network gas fees/i)).not.toBeInTheDocument();
    });

    it("opens the donation modal when clicking Donate by Card", async () => {
      renderWidget({ ...defaultProps, walletAddress: null });
      fireEvent.click(screen.getByRole("button", { name: "Donate by Card" }));
      await waitFor(() => {
        expect(screen.getByTestId("donation-modal")).toBeInTheDocument();
      });
    });

    it("keeps standard wallet-connected layout when charity has a legacy wallet (grandfathered)", () => {
      // walletDesignationStatus not provided — treated as legacy: donations allowed, no card-only layout
      renderWidget();
      expect(
        screen.queryByText(/Wallet donations aren.t available/),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Donate by Card" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Donate with Wallet/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/hasn't connected a crypto wallet yet/),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(
          "0.5% platform fee on direct donations. Network gas fees apply.",
        ),
      ).toBeInTheDocument();
    });

    it("keeps standard wallet-connected layout when designation status is active", () => {
      renderWidget({ ...defaultProps, walletDesignationStatus: "active" });
      expect(
        screen.queryByRole("button", { name: "Donate by Card" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Donate with Wallet/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(
          "0.5% platform fee on direct donations. Network gas fees apply.",
        ),
      ).toBeInTheDocument();
    });

    it("renders card-first layout without warning banner when designation is mid-flight", () => {
      renderWidget({
        ...defaultProps,
        walletAddress: null,
        walletDesignationStatus: "pending_email_confirmation",
      });
      expect(
        screen.queryByText(/Wallet donations aren.t available/),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Donate by Card" }),
      ).not.toBeDisabled();
      expect(
        screen.getByRole("button", { name: /Donate with Wallet/ }),
      ).toBeDisabled();
      expect(screen.getByText("Not yet enabled")).toBeInTheDocument();
      expect(
        screen.getByText(
          "This charity hasn't connected a crypto wallet yet. Your gift is processed securely and receives an instant tax receipt.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "0.5% platform fee · Standard card processing fees apply.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Network gas fees/i)).not.toBeInTheDocument();
    });

    it("shows legacy banner when wallet present but status is 'unset' (post-migration grandfather)", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "unset",
      });
      expect(
        screen.getByText(/using a legacy wallet address/),
      ).toBeInTheDocument();
    });
  });

  describe("Donate button gating", () => {
    it("enables Donate when status is 'active'", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
      });
      expect(screen.getByText("Donate").closest("button")).not.toBeDisabled();
    });

    it("keeps Donate by Card enabled for card gifts when status is pending", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "pending_email_confirmation",
      });
      expect(
        screen.getByText("Donate by Card").closest("button"),
      ).not.toBeDisabled();
    });

    it("keeps Donate by Card enabled for card gifts when no wallet and no status", () => {
      renderWidget({ ...defaultProps, walletAddress: null });
      expect(
        screen.getByText("Donate by Card").closest("button"),
      ).not.toBeDisabled();
    });
  });

  describe("Donation modal", () => {
    it("opens the donation modal when the user clicks Donate", async () => {
      renderWidget({ ...defaultProps, walletDesignationStatus: "active" });
      fireEvent.click(screen.getByText("Donate"));
      await waitFor(() => {
        expect(screen.getByTestId("donation-modal")).toBeInTheDocument();
      });
    });

    it("does not show the donation modal before the Donate button is clicked", () => {
      renderWidget();
      expect(screen.queryByTestId("donation-modal")).not.toBeInTheDocument();
    });
  });

  describe("Jurisdiction gating (GIV-1052)", () => {
    it("disables Donate for non-US charities", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
        country: "GB",
      });
      expect(screen.getByText("Donate").closest("button")).toBeDisabled();
    });

    it("shows jurisdiction banner for non-US charities", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
        country: "MX",
      });
      expect(
        screen.getByText(
          /Donations to charities outside the United States are not yet available/,
        ),
      ).toBeInTheDocument();
    });

    it("does not show jurisdiction banner for US charities", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
        country: "US",
      });
      expect(
        screen.queryByText(/Donations to charities outside the United States/),
      ).not.toBeInTheDocument();
    });

    it("treats null country as US (backwards compatibility)", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
        country: null,
      });
      expect(screen.getByText("Donate").closest("button")).not.toBeDisabled();
    });

    it("treats undefined country as US (backwards compatibility)", () => {
      renderWidget({
        ...defaultProps,
        walletDesignationStatus: "active",
      });
      expect(screen.getByText("Donate").closest("button")).not.toBeDisabled();
    });

    it("hides wallet-status and card-only UI for non-US charities", () => {
      renderWidget({
        ...defaultProps,
        walletAddress: null,
        country: "CA",
      });
      expect(
        screen.queryByText(/Wallet donations aren.t available/),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Donate by Card" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Donate with Wallet/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/hasn't connected a crypto wallet yet/),
      ).not.toBeInTheDocument();
      expect(screen.getByText("Donate").closest("button")).toBeDisabled();
      expect(
        screen.getByText(/Donations to charities outside the United States/),
      ).toBeInTheDocument();
    });
  });
});
