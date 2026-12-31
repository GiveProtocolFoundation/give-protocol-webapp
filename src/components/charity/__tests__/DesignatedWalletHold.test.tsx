import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  cancelWalletChange,
  cancelWalletChangeByToken,
  confirmWalletByToken,
  getDesignationState,
} from "@/services/walletDesignationService";
import CancelWalletChange from "@/pages/charity/CancelWalletChange";
import ConfirmWalletDesignation from "@/pages/charity/ConfirmWalletDesignation";
import { DesignatedWalletCard } from "../DesignatedWalletCard";
import { DonateWidget } from "../DonateWidget";

const mockState = jest.mocked(getDesignationState);
const mockCancel = jest.mocked(cancelWalletChange);
const DAY_MS = 24 * 60 * 60 * 1000;

const firstHold = {
  status: "pending_initial_cooldown",
  walletAddress: null,
  walletKind: null,
  designatedAt: null,
  pendingWalletAddress: "0xnew",
  pendingWalletEffectiveAt: new Date(Date.now() + 2.5 * DAY_MS).toISOString(),
} as const;

/** Renders the wallet card. */
function renderCard(): void {
  render(<DesignatedWalletCard charityProfileId="cp-1" charityName="Char" />);
}

describe("wallet in its 72-hour hold", () => {
  beforeEach(() => {
    mockState.mockReset();
    mockCancel.mockResolvedValue({ ok: true, data: { source: "dashboard" } });
  });

  it("shows a first wallet without a current one, and cancels it", async () => {
    mockState.mockResolvedValue(firstHold);
    renderCard();
    expect(await screen.findByText(/Your wallet goes live in 2d/)).toBeTruthy();
    expect(screen.getByText("0xnew")).toBeTruthy();
    expect(screen.queryByText("Current:")).toBeNull();
    fireEvent.click(screen.getByText("Cancel this wallet"));
    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalledWith("cp-1");
    });
  });

  it("shows the current wallet during a change", async () => {
    mockState.mockResolvedValue({
      ...firstHold,
      status: "pending_change_cooldown",
      walletAddress: "0xold",
    });
    renderCard();
    expect(await screen.findByText(/Wallet change in 2d/)).toBeTruthy();
    expect(screen.getByText("0xold")).toBeTruthy();
  });

  it("explains the hold while the email is unanswered", async () => {
    mockState.mockResolvedValue({
      ...firstHold,
      status: "pending_email_confirmation",
      pendingWalletEffectiveAt: null,
    });
    renderCard();
    expect(
      await screen.findByText(/goes live 72 hours after the link is clicked/),
    ).toBeTruthy();
  });

  it("says when a confirmed wallet goes live", async () => {
    jest.mocked(confirmWalletByToken).mockResolvedValue({
      ok: true,
      data: {
        pendingWalletAddress: "0xnew",
        cooldownEffectiveAt: "2027-01-04T12:00:00.000Z",
      },
    });
    render(
      <MemoryRouter initialEntries={["/x?token=tok"]}>
        <ConfirmWalletDesignation />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Security hold started")).toBeTruthy();
    expect(screen.getByText(/goes live on .*2027/)).toBeTruthy();
    expect(screen.getByText("0xnew")).toBeTruthy();
  });

  it("does not claim another wallet is in use after a cancellation", async () => {
    jest
      .mocked(cancelWalletChangeByToken)
      .mockResolvedValue({ ok: true, data: { source: "email_link" } });
    render(
      <MemoryRouter initialEntries={["/x?token=tok"]}>
        <CancelWalletChange />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText(/The pending wallet was cancelled/),
    ).toBeTruthy();
  });

  it("offers donors cards only", () => {
    render(
      <DonateWidget
        ein="12-3456789"
        charityName="Char"
        charityId="cp-1"
        walletAddress="0xlegacy"
        walletDesignationStatus="pending_initial_cooldown"
        mode="sidebar"
        isVerified
      />,
    );
    expect(screen.getByText(/Standard card processing fees/)).toBeTruthy();
    expect(screen.queryByText(/Network gas fees/)).toBeNull();
  });
});
