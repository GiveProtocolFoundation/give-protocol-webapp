/**
 * Phase 1A mobile web (foundation-ops#102): phone-width layout checks.
 *
 * Asserts that the public, donor and auth routes have no horizontal scroll at
 * 375 px and 414 px wide, and that form fields are at least 16 px so iOS Safari
 * does not zoom on focus. Supabase is stubbed so no backend is needed.
 */

const ROUTES = [
  "/",
  "/browse",
  "/opportunities",
  "/contributions",
  "/auth",
  "/auth/signup",
  "/auth/charity",
  "/login",
  "/auth/reset-password",
];

const WIDTHS = [375, 414];

describe("Phone layouts (no horizontal scroll)", () => {
  beforeEach(() => {
    cy.intercept("GET", "**/rest/v1/**", { statusCode: 200, body: [] });
    cy.intercept("POST", "**/rest/v1/rpc/**", { statusCode: 200, body: null });
  });

  WIDTHS.forEach((width) => {
    ROUTES.forEach((route) => {
      it(`${route} fits ${width} px`, () => {
        cy.viewport(width, 812);
        cy.visit(route);
        cy.get("body").should("be.visible");
        cy.document().then((doc) => {
          const { scrollWidth, clientWidth } = doc.documentElement;
          expect(scrollWidth, "page scroll width").to.be.at.most(clientWidth);
          const fields = Array.from(
            doc.querySelectorAll<HTMLElement>("input, select, textarea"),
          ).filter((el) => {
            const type = el.getAttribute("type") ?? "";
            return (
              el.offsetParent !== null &&
              !["checkbox", "radio", "range", "hidden"].includes(type)
            );
          });
          fields.forEach((el) => {
            const size = Number.parseFloat(getComputedStyle(el).fontSize);
            expect(size, `${el.tagName} font size`).to.be.at.least(16);
          });
        });
      });
    });
  });
});

describe("Wallet modal on a phone", () => {
  it("fits an iPhone X and keeps the primary action reachable", () => {
    cy.viewport("iphone-x");
    cy.visit("/auth");
    cy.contains("button", /^Connect$/).click();
    cy.get("dialog[open]").then(($dialog) => {
      const rect = $dialog[0].getBoundingClientRect();
      expect(rect.left).to.be.at.least(0);
      expect(rect.right).to.be.at.most(375);
      expect(rect.bottom).to.be.at.most(812);
    });
    cy.contains("button", /Next Step/).should("be.visible");
  });
});
