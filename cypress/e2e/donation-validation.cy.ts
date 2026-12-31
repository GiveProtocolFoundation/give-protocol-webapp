/**
 * GIV-984 — donation form hardening e2e coverage.
 *
 * 1. Live amount validation on the crypto path: Donate button disabled for
 *    $0, negatives, and amounts > 1,000,000, with live inline errors.
 * 2. Negative input renders an explicit error and is never silently
 *    rewritten to a positive amount.
 * 3. Card path enforces the same bound and then links to /checkout, where the
 *    payment happens.
 *
 * CI requirement (same as donation-base.cy.ts): the dev server must be
 * started with VITE_BASE_DONATION_ADDRESS=0x712461A7dFc0bf480023bbCB492F97F7c9d40A54
 * and VITE_HELCIM_CHECKOUT_ENABLED=true.
 */

const TEST_WALLET = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const CHAIN_ID = 8453;
const HEX_ID = "0x2105";

/** ABI-encodes an integer as a zero-padded 32-byte hex string */
function abiUint256(n: bigint | number): string {
  return `0x${BigInt(n).toString(16).padStart(64, "0")}`;
}

/** Stubs window.ethereum (Base chain) so the crypto path can connect. */
function stubEthereum(win: Window & typeof globalThis): void {
  const ethereum = {
    isMetaMask: true as const,
    chainId: HEX_ID,
    selectedAddress: null as string | null,

    request(args: { method: string; params?: unknown[] }): Promise<unknown> {
      switch (args.method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return Promise.resolve([TEST_WALLET]);

        case "eth_chainId":
          return Promise.resolve(HEX_ID);

        case "net_version":
          return Promise.resolve(String(CHAIN_ID));

        case "eth_getBalance":
          return Promise.resolve(abiUint256(BigInt("1000000000000000000")));

        case "eth_getCode":
          return Promise.resolve("0x608060405234");

        case "eth_call": {
          const callParams = (args.params as Array<{ data?: string }>)[0] ?? {};
          const data = callParams.data ?? "";
          if (data.startsWith("0x70a08231")) {
            // balanceOf(address) → 2,000,000 tokens (18 decimals) so the
            // 1,000,000 cap boundary stays under the mocked balance
            return Promise.resolve(
              abiUint256(BigInt("2000000000000000000000000")),
            );
          }
          if (data.startsWith("0x313ce567")) {
            // decimals() → 18
            return Promise.resolve(abiUint256(18));
          }
          return Promise.resolve(`0x${"f".repeat(64)}`);
        }

        case "eth_estimateGas":
          return Promise.resolve("0x5208");

        case "eth_gasPrice":
        case "eth_maxFeePerGas":
        case "eth_maxPriorityFeePerGas":
          return Promise.resolve("0x3B9ACA00");

        default:
          return Promise.resolve(null);
      }
    },

    on(_event: string, _listener: unknown): void {
      // intentional no-op for event subscriptions
    },

    removeListener(_event: string, _listener: unknown): void {
      // intentional no-op
    },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (win as any).ethereum = ethereum;
}

/** Mocks Supabase REST/auth so no real backend is needed. */
function stubSupabase(): void {
  cy.intercept("GET", "**/rest/v1/**", {
    statusCode: 200,
    body: [],
  }).as("supabaseGet");

  cy.intercept("POST", "**/rest/v1/**", {
    statusCode: 201,
    body: {},
  }).as("supabasePost");

  cy.intercept("GET", "**/auth/v1/**", {
    statusCode: 200,
    body: { user: null, session: null },
  }).as("supabaseAuthGet");

  cy.intercept("POST", "**/auth/v1/**", {
    statusCode: 200,
    body: { user: null, session: null },
  }).as("supabaseAuthPost");
}

describe("Donation form validation (GIV-984)", () => {
  describe("crypto path — live validation (AC1 + AC2)", () => {
    beforeEach(() => {
      stubSupabase();
      cy.intercept("GET", "**/rest/v1/causes*", {
        statusCode: 200,
        body: {
          id: "cause-1",
          name: "Test Cause",
          description: "A cause for this test",
          target_amount: 1000,
          raised_amount: 0,
          charity_id: "0x537f232A75F59F3CAbeBf851E0810Fc95F42aa75",
          category: "Education",
          status: "active",
        },
      });
      cy.visit("/causes/cause-1", {
        onBeforeLoad: stubEthereum,
      });
    });

    it("disables Donate and shows live inline errors for 0, negative, and over-cap amounts", () => {
      cy.contains("button", /give once/i).click();
      cy.contains("button", /^wallet$/i).click();
      cy.contains("button", /connect wallet/i).click();

      cy.contains("button", /donate now/i, { timeout: 10_000 }).should("exist");

      // Accept Art.9 consent so only the amount gates the button
      cy.get("#art9-consent").check();

      /** Crypto amount input element */
      const amountInput = () => cy.get("#donation-amount-input");
      /** Donate Now submit button */
      const donateButton = () => cy.contains("button", /donate now/i);
      /** Live inline amount error element */
      const amountError = () => cy.get('[data-testid="donation-amount-error"]');

      // $0 — live error + disabled Donate
      amountInput().clear().type("0");
      amountError().should("be.visible").and("contain", "greater than 0");
      donateButton().should("be.disabled");

      // -5 — explicit error; the field keeps the raw negative value
      amountInput().clear().type("-5");
      amountError().should("be.visible").and("contain", "greater than 0");
      amountInput().should("have.value", "-5");
      donateButton().should("be.disabled");

      // 1,000,001 — upper-bound error + disabled Donate
      amountInput().clear().type("1000001");
      amountError()
        .should("be.visible")
        .and("contain", "Maximum donation amount");
      donateButton().should("be.disabled");

      // 1,000,000 — exactly at the cap is valid
      amountInput().clear().type("1000000");
      amountError().should("not.exist");
      donateButton().should("not.be.disabled");

      // valid small amount — error clears, Donate enabled
      amountInput().clear().type("0.01");
      amountError().should("not.exist");
      donateButton().should("not.be.disabled");
    });
  });

  describe("card path — same bound, then /checkout (AC3)", () => {
    const charityId = "5f34f923-b0d4-4c53-ae2b-b34df5131ac2";

    beforeEach(() => {
      stubSupabase();
      cy.intercept("GET", "**/rest/v1/causes*", {
        statusCode: 200,
        body: {
          id: "cause-1",
          name: "Test Cause",
          description: "A cause for this test",
          target_amount: 1000,
          raised_amount: 0,
          charity_id: charityId,
          category: "Education",
          status: "active",
        },
      });
      cy.visit("/causes/cause-1");
    });

    it("shows live inline errors and links to the checkout page", () => {
      cy.contains("button", /give once/i).click();
      cy.get("#fiat-currency-select").select("EUR");

      /** Custom card amount input element */
      const customInput = () =>
        cy.get('input[aria-label^="Custom donation amount"]');
      /** Live inline amount error element */
      const amountError = () => cy.get('[data-testid="donation-amount-error"]');
      /** Continue button, shown while the amount is not allowed */
      const continueButton = () =>
        cy.contains("button", /continue to secure payment/i);

      customInput().clear().type("0");
      amountError().should("be.visible").and("contain", "greater than 0");
      continueButton().should("be.disabled");

      customInput().clear().type("-5");
      amountError().should("be.visible").and("contain", "greater than 0");
      customInput().should("have.value", "-5");
      continueButton().should("be.disabled");

      customInput().clear().type("1000001");
      amountError()
        .should("be.visible")
        .and("contain", "Maximum donation amount");
      continueButton().should("be.disabled");

      customInput().clear().type("50");
      amountError().should("not.exist");
      cy.contains("a", /continue to secure payment/i).should(
        "have.attr",
        "href",
        `/checkout?charity=${charityId}&amount=50&currency=EUR&fees=0`,
      );
    });
  });
});
