import { webcrypto } from "node:crypto";
import { TextEncoder, TextDecoder } from "node:util";
import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { resetMockState, setMockResult } from "@/lib/supabase";
import { clearAllVaultKeys } from "@/lib/privateGiving/keyStore";
import {
  createVault,
  saveRecord,
} from "@/lib/privateGiving/privateGivingService";
import { generateRecoveryCode } from "@/lib/privateGiving/recoveryCode";
import type {
  PrivateGivingRepository,
  VaultRow,
} from "@/lib/privateGiving/vaultRepository";
import PrivateGivingPage from "../PrivateGivingPage";

const mockUseAuth = jest.mocked(useAuth);

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", {
    value: webcrypto,
    configurable: true,
  });
}
if (typeof globalThis.TextEncoder === "undefined") {
  Object.defineProperty(globalThis, "TextEncoder", {
    value: TextEncoder,
    configurable: true,
  });
}
if (typeof globalThis.TextDecoder === "undefined") {
  Object.defineProperty(globalThis, "TextDecoder", {
    value: TextDecoder,
    configurable: true,
  });
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <PrivateGivingPage />
    </MemoryRouter>,
  );

describe("PrivateGivingPage", () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearAllVaultKeys();
    resetMockState();
    mockUseAuth.mockReturnValue({
      ...mockUseAuth(),
      user: { id: "11111111-1111-4111-8111-111111111111" },
    } as unknown as ReturnType<typeof useAuth>);
  });

  it("shows the standing notice, lets the donor hide and re-show it across reloads, and asks for consent before first use", async () => {
    setMockResult("donor_vaults", { data: null, error: null });
    const first = renderPage();
    expect(
      screen.getByText(
        "These are your private records. Give Protocol doesn't check them and makes no statement about them to any tax authority.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(
      screen.queryByText(
        "These are your private records. Give Protocol doesn't check them and makes no statement about them to any tax authority.",
      ),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show privacy notice" }),
    ).toBeInTheDocument();

    // Persists across remount / reload
    first.unmount();
    renderPage();
    expect(
      screen.queryByText(
        "These are your private records. Give Protocol doesn't check them and makes no statement about them to any tax authority.",
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Show privacy notice" }),
    );
    expect(
      screen.getByText(
        "These are your private records. Give Protocol doesn't check them and makes no statement about them to any tax authority.",
      ),
    ).toBeInTheDocument();

    expect(await screen.findByText("Before you start")).toBeInTheDocument();
    expect(
      screen.getByText(/Receipts can reveal sensitive information/),
    ).toBeInTheDocument();

    const continueButton = screen.getByRole("button", { name: "Continue" });
    expect(continueButton).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(continueButton).toBeEnabled();
    fireEvent.click(continueButton);

    // The recovery code is shown once, and must be stored before going on
    expect(await screen.findByText("Your recovery code")).toBeInTheDocument();
    expect(screen.getByLabelText("Recovery code").textContent).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/,
    );
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("lets the donor dismiss the backup reminder banner and keeps it hidden on reload", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    let vaultRow: VaultRow | null = null;
    const records: Array<{
      id: string;
      user_id: string;
      schema_version: number;
      key_version: number;
      encrypted_payload: string;
      created_at: string;
      updated_at: string;
    }> = [];
    const repo: PrivateGivingRepository = {
      getVault() {
        return Promise.resolve(vaultRow);
      },
      createVault(row) {
        const now = new Date().toISOString();
        vaultRow = {
          ...row,
          last_backup_at: null,
          created_at: now,
          updated_at: now,
        };
        return Promise.resolve(vaultRow);
      },
      setLocale() {
        return Promise.resolve();
      },
      markBackedUp() {
        return Promise.resolve();
      },
      resetVault() {
        return Promise.resolve(2);
      },
      deleteAll() {
        return Promise.resolve();
      },
      listRecords() {
        return Promise.resolve(records);
      },
      insertRecords(rows) {
        const now = new Date().toISOString();
        for (const row of rows) {
          records.push({
            ...row,
            created_at: row.created_at ?? now,
            updated_at: now,
          });
        }
        return Promise.resolve();
      },
      updateRecord(row) {
        const now = new Date().toISOString();
        return Promise.resolve({
          ...row,
          created_at: now,
          updated_at: now,
        });
      },
      deleteRecord() {
        return Promise.resolve();
      },
    };

    const { key } = await createVault(
      repo,
      userId,
      generateRecoveryCode(),
      "en",
      1000,
    );
    await saveRecord(repo, key, {
      schema_version: 1,
      charity_name: "Hope Kitchen",
    });

    setMockResult("donor_vaults", { data: vaultRow, error: null });
    setMockResult("external_giving_records", { data: records, error: null });

    const first = renderPage();
    expect(
      await screen.findByText(/You have records that are not backed up yet/),
    ).toBeInTheDocument();

    // Hide the backup banner (standing notice is also visible; the backup banner is the second Hide button)
    const hideButtons = screen.getAllByRole("button", { name: "Hide" });
    fireEvent.click(hideButtons[hideButtons.length - 1]);
    expect(
      screen.queryByText(/You have records that are not backed up yet/),
    ).not.toBeInTheDocument();

    first.unmount();
    renderPage();
    expect(await screen.findByText("Hope Kitchen")).toBeInTheDocument();
    expect(
      screen.queryByText(/You have records that are not backed up yet/),
    ).not.toBeInTheDocument();
  });

  it("asks for the recovery code when the vault exists but this device has no key", async () => {
    setMockResult("donor_vaults", {
      data: {
        user_id: "11111111-1111-4111-8111-111111111111",
        public_key: "x".repeat(87),
        key_version: 1,
        wrapped_private_key: {},
        consent_version: "2027-01-v1",
        consented_at: "2027-01-01T00:00:00Z",
        locale: "en",
        last_backup_at: null,
        created_at: "2027-01-01T00:00:00Z",
        updated_at: "2027-01-01T00:00:00Z",
      },
      error: null,
    });
    renderPage();
    expect(await screen.findByText("Unlock your records")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "I lost my recovery code" }),
    );
    expect(
      screen.getByText(
        /Records you added after your last backup will be lost for good/,
      ),
    ).toBeInTheDocument();
  });
});
