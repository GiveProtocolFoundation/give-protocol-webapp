/**
 * Netlify build plugin: keeps the PayPal sandbox out of production and allows
 * it on previews. Header rules in netlify.toml cannot differ by context.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  addSandbox,
  allowsSandbox,
  isCheckoutPath,
  SANDBOX_HOST,
} from "../../../scripts/checkout-csp.mjs";

const CSP = "Content-Security-Policy";

/** Add the sandbox to the checkout header rules of a preview */
export function onPreBuild({ netlifyConfig }) {
  if (!allowsSandbox(process.env.CONTEXT)) return;
  netlifyConfig.headers = netlifyConfig.headers.map((rule) =>
    isCheckoutPath(rule.for)
      ? {
          ...rule,
          values: { ...rule.values, [CSP]: addSandbox(rule.values[CSP]) },
        }
      : rule,
  );
}

/** Stop a production deploy that would allow the sandbox */
export function onPostBuild({ netlifyConfig, constants, utils }) {
  if (allowsSandbox(process.env.CONTEXT)) return;
  const page = readFileSync(
    join(constants.PUBLISH_DIR, "checkout.html"),
    "utf8",
  );
  const rules = netlifyConfig.headers.filter((rule) =>
    isCheckoutPath(rule.for),
  );
  if ((page + JSON.stringify(rules)).includes(SANDBOX_HOST)) {
    utils.build.failBuild("The checkout page allows the PayPal sandbox");
  }
}
