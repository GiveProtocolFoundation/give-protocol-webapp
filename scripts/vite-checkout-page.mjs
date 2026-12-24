import {
  addSandbox,
  allowsSandbox,
  isCheckoutPath,
  LIVE_HOST,
  META_CSP,
  SANDBOX_HOST,
} from "./checkout-csp.mjs";

/**
 * Serve checkout.html for every checkout path, as the hosts do
 * @param {{ url?: string }} req - Request
 * @param {unknown} _res - Response, unused
 * @param {() => void} next - Next handler
 */
function rewriteCheckoutPath(req, _res, next) {
  const { pathname, search } = new URL(req.url ?? "/", "http://localhost");
  if (isCheckoutPath(pathname)) req.url = `/checkout.html${search}`;
  next();
}

/**
 * Whether this run of Vite may use the PayPal sandbox
 * @param {string} command - "serve" for the dev server, "build" for a build
 * @returns {boolean} False for a production build
 */
function usesSandbox(command) {
  return command === "serve" || allowsSandbox(process.env.CONTEXT);
}

/**
 * Vite plugin for the checkout page: local paths, and the PayPal sandbox in
 * test builds
 * @returns {import("vite").Plugin} Plugin
 */
export function checkoutPage() {
  let isSandbox = false;
  return {
    name: "checkout-page",
    config(_config, { command }) {
      isSandbox = usesSandbox(command);
      return {
        define: {
          "import.meta.env.VITE_PAYPAL_ORIGIN": JSON.stringify(
            isSandbox ? SANDBOX_HOST : LIVE_HOST,
          ),
        },
      };
    },
    configureServer(server) {
      server.middlewares.use(rewriteCheckoutPath);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteCheckoutPath);
    },
    transformIndexHtml(html, { filename }) {
      if (!isSandbox || !filename.endsWith("checkout.html")) return html;
      return html.replace(
        META_CSP,
        (_match, before, csp) => before + addSandbox(csp),
      );
    },
  };
}
