import { jest, describe, it, expect, beforeEach } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { CharityClaimForm } from "../../auth/CharityClaimForm";
import { supabase } from "@/lib/supabase";
import { claimCharityProfileForUser } from "@/services/charityProfileService";
import { useToast } from "@/contexts/ToastContext";
import type { CharityOrganization } from "@/types/charityOrganization";

// All mocks handled via moduleNameMapper:
// supabase, validation, ui/Button, ui/Input, PasswordStrengthBar, logger, ToastContext

const mockSupabase = jest.mocked(supabase);
const mockClaimForUser = jest.mocked(claimCharityProfileForUser);
const mockUseToast = jest.mocked(useToast);

const mockOrganization: CharityOrganization = {
  id: "org-1",
  ein: "12-3456789",
  name: "Test Charity Foundation",
  city: "San Francisco",
  state: "CA",
  zip: "94102",
  ntee_cd: "B20",
  deductibility: "1",
  is_on_platform: false,
  platform_charity_id: null,
  rank: 1,
  country: "US",
  registry_source: "irs",
  data_source: "bmf",
  data_vintage: "2024-01",
  last_synced_at: null,
};

const mockOnBack = jest.fn();

const renderForm = (
  organization: CharityOrganization = mockOrganization,
  onBack: () => void = mockOnBack,
) =>
  render(
    <MemoryRouter initialEntries={["/claim"]}>
      <Routes>
        <Route
          path="/claim"
          element={
            <CharityClaimForm organization={organization} onBack={onBack} />
          }
        />
        <Route
          path="/auth/registration-success"
          element={<div>Registration success page</div>}
        />
      </Routes>
    </MemoryRouter>,
  );

const fillFormFields = () => {
  fireEvent.change(screen.getByLabelText(/^contact name$/i), {
    target: { name: "contactName", value: "Jane Doe" },
  });
  fireEvent.change(screen.getByLabelText(/^contact email$/i), {
    target: { name: "contactEmail", value: "jane@example.com" },
  });
  fireEvent.change(screen.getByLabelText(/^second contact name$/i), {
    target: { name: "secondContactName", value: "John Smith" },
  });
  fireEvent.change(screen.getByLabelText(/^second contact email$/i), {
    target: { name: "secondContactEmail", value: "john@example.com" },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { name: "password", value: "SecurePass1!" },
  });
  fireEvent.change(screen.getByLabelText(/confirm password/i), {
    target: { name: "confirmPassword", value: "SecurePass1!" },
  });
};

describe("CharityClaimForm", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Add signUp to auth mock since supabaseMock.js doesn't include it
    (mockSupabase.auth as Record<string, unknown>).signUp = jest
      .fn()
      .mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });

    mockSupabase.from("profiles").insert = jest
      .fn()
      .mockResolvedValue({ error: null });
    mockSupabase.rpc.mockResolvedValue({ data: null, error: null });
    mockClaimForUser.mockResolvedValue({ profile: null, error: null });
  });

  describe("Rendering", () => {
    it("renders the back to search button", () => {
      renderForm();
      expect(screen.getByText("Back to search")).toBeInTheDocument();
    });

    it("renders organization details from registry", () => {
      renderForm();
      expect(
        screen.getByText("Organization Details (from Registry)"),
      ).toBeInTheDocument();
      expect(screen.getByText("Test Charity Foundation")).toBeInTheDocument();
      expect(screen.getByText("12-3456789")).toBeInTheDocument();
    });

    it("renders location when city, state, and zip are present", () => {
      renderForm();
      expect(screen.getByText("San Francisco, CA, 94102")).toBeInTheDocument();
    });

    it("does not render location when city, state, and zip are all null", () => {
      const orgWithoutLocation: CharityOrganization = {
        ...mockOrganization,
        city: null,
        state: null,
        zip: null,
      };
      renderForm(orgWithoutLocation);
      expect(screen.queryByText("Location:")).not.toBeInTheDocument();
    });

    it("renders contact information fields", () => {
      renderForm();
      expect(screen.getByText("Contact Information")).toBeInTheDocument();
      expect(screen.getByLabelText(/^contact name$/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/^contact email$/i)).toBeInTheDocument();
      expect(screen.getByText("Second Contact")).toBeInTheDocument();
      expect(
        screen.getByLabelText(/^second contact name$/i),
      ).toBeInTheDocument();
      expect(
        screen.getByLabelText(/^second contact email$/i),
      ).toBeInTheDocument();
      expect(screen.queryByLabelText(/contact phone/i)).not.toBeInTheDocument();
    });

    it("renders account security fields", () => {
      renderForm();
      expect(screen.getByText("Account Security")).toBeInTheDocument();
      expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    });

    it("renders the submit button with default text", () => {
      renderForm();
      expect(
        screen.getByRole("button", { name: /claim organization/i }),
      ).toBeInTheDocument();
    });
  });

  describe("Back button", () => {
    it("calls onBack when back button is clicked", () => {
      renderForm();
      fireEvent.click(screen.getByText("Back to search"));
      expect(mockOnBack).toHaveBeenCalledTimes(1);
    });
  });

  describe("Form input handling", () => {
    it("updates form fields when user types", () => {
      renderForm();
      const nameInput = screen.getByLabelText(
        /^contact name$/i,
      ) as HTMLInputElement;
      fireEvent.change(nameInput, {
        target: { name: "contactName", value: "John Smith" },
      });
      expect(nameInput.value).toBe("John Smith");
    });

    it("clears error when a field is changed", async () => {
      renderForm();
      // Submit empty form to trigger validation errors
      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText(/please correct the validation errors/i),
        ).toBeInTheDocument();
      });

      // Change a field to clear errors
      fireEvent.change(screen.getByLabelText(/^contact name$/i), {
        target: { name: "contactName", value: "Jane" },
      });

      await waitFor(() => {
        expect(
          screen.queryByText(/please correct the validation errors/i),
        ).not.toBeInTheDocument();
      });
    });
  });

  describe("Validation", () => {
    it("shows validation errors when submitting empty form", async () => {
      renderForm();
      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getAllByText(/name must be between 2 and 100 characters/i)
            .length,
        ).toBeGreaterThan(0);
      });
    });

    it("shows email validation error for invalid email", async () => {
      renderForm();

      fireEvent.change(screen.getByLabelText(/^contact name$/i), {
        target: { name: "contactName", value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^contact email$/i), {
        target: { name: "contactEmail", value: "not-an-email" },
      });

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getAllByText(/please enter a valid email address/i).length,
        ).toBeGreaterThan(0);
      });
    });

    it("rejects a second contact email identical to the signer email", async () => {
      renderForm();

      fireEvent.change(screen.getByLabelText(/^contact name$/i), {
        target: { name: "contactName", value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^contact email$/i), {
        target: { name: "contactEmail", value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^second contact name$/i), {
        target: { name: "secondContactName", value: "John Smith" },
      });
      fireEvent.change(screen.getByLabelText(/^second contact email$/i), {
        target: { name: "secondContactEmail", value: "JANE@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { name: "password", value: "SecurePass1!" },
      });
      fireEvent.change(screen.getByLabelText(/confirm password/i), {
        target: { name: "confirmPassword", value: "SecurePass1!" },
      });

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText(
            /second contact email must be different from the primary email/i,
          ),
        ).toBeInTheDocument();
      });
      expect(mockSupabase.auth.signUp).not.toHaveBeenCalled();
    });

    it("shows password mismatch error", async () => {
      renderForm();

      fireEvent.change(screen.getByLabelText(/^contact name$/i), {
        target: { name: "contactName", value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^contact email$/i), {
        target: { name: "contactEmail", value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { name: "password", value: "SecurePass1!" },
      });
      fireEvent.change(screen.getByLabelText(/confirm password/i), {
        target: { name: "confirmPassword", value: "DifferentPass1!" },
      });

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
      });
    });

    it("shows password length error for short password", async () => {
      renderForm();

      fireEvent.change(screen.getByLabelText(/^contact name$/i), {
        target: { name: "contactName", value: "Jane Doe" },
      });
      fireEvent.change(screen.getByLabelText(/^contact email$/i), {
        target: { name: "contactEmail", value: "jane@example.com" },
      });
      fireEvent.change(screen.getByLabelText(/^password$/i), {
        target: { name: "password", value: "short" },
      });
      fireEvent.change(screen.getByLabelText(/confirm password/i), {
        target: { name: "confirmPassword", value: "short" },
      });

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText(/password must be at least 8 characters long/i),
        ).toBeInTheDocument();
      });
    });
  });

  describe("Successful submission", () => {
    it("calls supabase signUp with correct data", async () => {
      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        const signUpFn = mockSupabase.auth.signUp as jest.Mock;
        expect(signUpFn).toHaveBeenCalledWith({
          email: "jane@example.com",
          password: "SecurePass1!",
          options: {
            data: {
              type: "charity",
              organizationName: "Test Charity Foundation",
              ein: "12-3456789",
            },
            emailRedirectTo: `${window.location.origin}/auth/callback?email=jane%40example.com`,
          },
        });
      });
    });

    it("calls claimCharityProfileForUser with claim params", async () => {
      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockClaimForUser).toHaveBeenCalledWith({
          ein: "12-3456789",
          signerName: "Jane Doe",
          signerEmail: "jane@example.com",
          signerPhone: null,
          publicContactEmail: "jane@example.com",
          secondContactName: "John Smith",
          secondContactEmail: "john@example.com",
        });
      });
    });

    it("navigates to registration success page on successful submission", async () => {
      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText("Registration success page"),
        ).toBeInTheDocument();
      });
    });
  });

  describe("Error handling", () => {
    it("shows sign-up error message when auth fails", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockResolvedValue({
          data: { user: null },
          error: { message: "Email already registered" },
        });

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText("Email already registered"),
        ).toBeInTheDocument();
      });
    });

    it("shows error when user ID is missing from sign-up response", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockResolvedValue({
          data: { user: null },
          error: null,
        });

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText("Account creation failed")).toBeInTheDocument();
      });
    });

    it("shows error message when submission throws", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockRejectedValue(new Error("Network error"));

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(screen.getByText("Network error")).toBeInTheDocument();
      });
    });

    it("shows generic error for non-Error thrown values", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockRejectedValue("unknown failure");

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByText("Failed to create account"),
        ).toBeInTheDocument();
      });
    });

    it("shows submitting text while form is processing", async () => {
      // Make signUp hang so we can observe the submitting state
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockImplementation(
          () =>
            new Promise(() => {
              // Never resolves
            }),
        );

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /creating account/i }),
        ).toBeInTheDocument();
      });
    });

    it("disables submit button while submitting", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockImplementation(
          () =>
            new Promise(() => {
              // Never resolves
            }),
        );

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /creating account/i }),
        ).toBeDisabled();
      });
    });
  });

  describe("GIV-300 toast call sites", () => {
    let mockShowToast: jest.Mock;
    let mockDismissToast: jest.Mock;

    beforeEach(() => {
      mockShowToast = jest.fn(() => "mock-toast-id");
      mockDismissToast = jest.fn();
      mockUseToast.mockReturnValue({
        showToast: mockShowToast,
        dismissToast: mockDismissToast,
      });
    });

    it("shows Verification email sent toast on successful claim submission", async () => {
      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "success",
            title: "Verification email sent",
            message: expect.stringContaining("inbox"),
          }),
        );
      });
    });

    it("still shows success toast when the claim fails but signup succeeded", async () => {
      (mockSupabase.auth as Record<string, unknown>).signUp = jest
        .fn()
        .mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        });
      (mockSupabase as Record<string, unknown>).from = jest
        .fn()
        .mockReturnValue({
          insert: jest.fn().mockResolvedValue({ error: null }),
        });
      mockClaimForUser.mockResolvedValue({
        profile: null,
        error: "Charity profile is already claimed (status: verified)",
      });

      renderForm();
      fillFormFields();

      const form = screen
        .getByRole("button", { name: /claim organization/i })
        .closest("form");
      if (!form) throw new Error("Could not find form element");
      fireEvent.submit(form);

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith(
          expect.objectContaining({
            type: "success",
            title: "Verification email sent",
          }),
        );
      });
    });
  });
});
