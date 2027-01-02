import { jest } from "@jest/globals";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DonorRegistration } from "../DonorRegistration";
import { TERMS_VERSION } from "@/constants/terms";
import { useUnifiedAuth } from "@/hooks/useUnifiedAuth";

const renderWithRouter = () =>
  render(
    <MemoryRouter>
      <DonorRegistration />
    </MemoryRouter>,
  );

// useUnifiedAuth and PasswordStrengthBar are both mocked via moduleNameMapper

const mockSignUpWithEmail = jest.fn();
const mockRegisterPasskey = jest.fn();
const mockSignUpWithPasskey = jest.fn();
const mockSignInWithGoogle = jest.fn();

const mockSignInWithWallet = jest.fn();
const mockUseUnifiedAuth = jest.mocked(useUnifiedAuth);

describe("DonorRegistration", () => {
  beforeEach(() => {
    mockSignUpWithEmail.mockClear();
    mockRegisterPasskey.mockClear();
    mockSignUpWithPasskey.mockClear();
    mockSignInWithGoogle.mockClear();
    mockSignInWithWallet.mockClear();
    mockUseUnifiedAuth.mockReturnValue({
      signUpWithEmail: mockSignUpWithEmail,
      registerPasskey: mockRegisterPasskey,
      signUpWithPasskey: mockSignUpWithPasskey,
      signInWithGoogle: mockSignInWithGoogle,
      signInWithWallet: mockSignInWithWallet,
      isPasskeySupported: true,
      loading: false,
      user: null,
      isAuthenticated: false,
      authMethod: null,
      email: null,
      walletAddress: null,
      isWalletConnected: false,
      isWalletLinked: false,
      chainId: null,
      role: "donor",
      walletAuthStep: null,
      error: null,
      signInWithEmail: jest.fn(),
      signInWithPasskey: jest.fn(),
      signInWithApple: jest.fn(),
      linkWallet: jest.fn(),
      unlinkWallet: jest.fn(),
      signOut: jest.fn(),
    });
  });

  it("renders the email field and primary auth buttons", () => {
    renderWithRouter();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByText("Sign up with Passkey")).toBeInTheDocument();
    expect(screen.getByText("Continue with Google")).toBeInTheDocument();
    expect(screen.getByText("Connect Wallet")).toBeInTheDocument();
  });

  it("renders privacy policy and terms of service links", () => {
    renderWithRouter();
    // Age-affirmation label + GDPR notice both link to /privacy, so multiple links exist
    const privacyLinks = screen.getAllByRole("link", {
      name: /privacy policy/i,
    });
    expect(privacyLinks.length).toBeGreaterThan(0);
    privacyLinks.forEach((link) =>
      expect(link).toHaveAttribute("href", "/privacy"),
    );
    const termsLink = screen.getByRole("link", { name: /terms of service/i });
    expect(termsLink).toHaveAttribute("href", "/legal");
  });

  it("does not render password fields by default", () => {
    renderWithRouter();
    expect(screen.queryByLabelText(/^password$/i)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/confirm password/i),
    ).not.toBeInTheDocument();
  });

  it("renders the 'Or set a password' collapsible toggle", () => {
    renderWithRouter();
    expect(screen.getByText("Or set a password")).toBeInTheDocument();
  });

  it("expands password fields when toggle is clicked", () => {
    renderWithRouter();
    fireEvent.click(screen.getByText("Or set a password"));
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create donor account/i }),
    ).toBeInTheDocument();
  });

  // --- Social / passkey paths: gated via PostAuthAgeConfirmModal ---

  it("calls signInWithGoogle when Google button is clicked and modal confirmed", async () => {
    mockSignInWithGoogle.mockResolvedValueOnce(undefined); // skipcq: JS-W1042 — mockResolvedValueOnce requires an argument
    renderWithRouter();
    fireEvent.click(screen.getByText("Continue with Google"));
    // PostAuthAgeConfirmModal is now visible
    expect(
      screen.getByRole("dialog", { name: /age confirmation/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(/I confirm.*16 or older/i));
    await waitFor(() => {
      expect(mockSignInWithGoogle).toHaveBeenCalled();
    });
  });

  it("calls signInWithWallet when wallet button is clicked and modal confirmed", async () => {
    mockSignInWithWallet.mockResolvedValueOnce(undefined); // skipcq: JS-W1042 — mockResolvedValueOnce requires an argument
    renderWithRouter();
    fireEvent.click(screen.getByText("Connect Wallet"));
    expect(
      screen.getByRole("dialog", { name: /age confirmation/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(/I confirm.*16 or older/i));
    await waitFor(() => {
      expect(mockSignInWithWallet).toHaveBeenCalled();
    });
  });

  it("calls signUpWithPasskey when passkey button clicked with valid email and modal confirmed", async () => {
    mockSignUpWithPasskey.mockResolvedValueOnce(undefined); // skipcq: JS-W1042 — mockResolvedValueOnce requires an argument
    renderWithRouter();
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    fireEvent.click(screen.getByText("Sign up with Passkey"));
    expect(
      screen.getByRole("dialog", { name: /age confirmation/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(/I confirm.*16 or older/i));
    await waitFor(() => {
      expect(mockSignUpWithPasskey).toHaveBeenCalledWith("donor@example.com", {
        terms: { version: TERMS_VERSION, locale: expect.any(String) },
      });
    });
  });

  it("shows error when passkey button clicked without email (modal confirmed)", async () => {
    renderWithRouter();
    fireEvent.click(screen.getByText("Sign up with Passkey"));
    expect(
      screen.getByRole("dialog", { name: /age confirmation/i }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText(/I confirm.*16 or older/i));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/email/i);
    });
    expect(mockSignUpWithPasskey).not.toHaveBeenCalled();
  });

  // --- Negative path: decline in PostAuthAgeConfirmModal ---

  it("does not call signInWithGoogle when modal is declined", () => {
    renderWithRouter();
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    fireEvent.click(screen.getByText("Continue with Google"));
    fireEvent.click(screen.getByText(/I am under 16/i));
    // Modal closes; auth fn not called
    expect(
      screen.queryByRole("dialog", { name: /age confirmation/i }),
    ).not.toBeInTheDocument();
    expect(mockSignInWithGoogle).not.toHaveBeenCalled();
    // PII cleared
    expect(screen.getByLabelText(/email/i)).toHaveValue("");
  });

  it("clears PII when age-affirmation checkbox is unchecked (email/password path)", () => {
    renderWithRouter();
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    // Check age affirmation
    fireEvent.click(screen.getByRole("checkbox"));
    // Uncheck — PII should be cleared
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByLabelText(/email/i)).toHaveValue("");
  });

  // --- Email / password path: gated by inline age-affirmation checkbox ---

  it("shows validation error for invalid email in password form", async () => {
    renderWithRouter();
    // Age-affirmation must be checked to enable the submit button
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Or set a password"));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "bad@domain" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /create donor account/i }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/valid email/i);
    });
    expect(mockSignUpWithEmail).not.toHaveBeenCalled();
  });

  it("shows validation error for short password", async () => {
    renderWithRouter();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Or set a password"));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "short" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "short" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /create donor account/i }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/8 characters/i);
    });
    expect(mockSignUpWithEmail).not.toHaveBeenCalled();
  });

  it("shows validation error when passwords do not match", async () => {
    renderWithRouter();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Or set a password"));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "different456" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /create donor account/i }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/do not match/i);
    });
    expect(mockSignUpWithEmail).not.toHaveBeenCalled();
  });

  it("calls signUpWithEmail with correct args on valid password form submission", async () => {
    mockSignUpWithEmail.mockResolvedValueOnce(undefined); // skipcq: JS-W1042 — mockResolvedValueOnce requires an argument
    renderWithRouter();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Or set a password"));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: "donor@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: "password123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password123" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /create donor account/i }),
    );
    await waitFor(() => {
      expect(mockSignUpWithEmail).toHaveBeenCalledWith(
        "donor@example.com",
        "password123",
        {
          type: "donor",
          terms: { version: TERMS_VERSION, locale: expect.any(String) },
        },
      );
    });
  });

  it("email/password submit button is always enabled but shows error when age-affirmation not checked", async () => {
    renderWithRouter();
    fireEvent.click(screen.getByText("Or set a password"));
    const submitBtn = screen.getByRole("button", {
      name: /create donor account/i,
    });
    // Button is enabled regardless of age-affirmation state
    expect(submitBtn).not.toBeDisabled();
    // Submit the form directly — age not affirmed yet
    const form = screen.getByRole("form", {
      name: /password registration form/i,
    });
    fireEvent.submit(form);
    await waitFor(() => {
      expect(
        screen.getByText(/please confirm you are 16 years of age or older/i),
      ).toBeInTheDocument();
    });
  });
});
