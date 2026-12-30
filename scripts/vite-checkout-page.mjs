import { isCheckoutPath } from "./checkout-csp.mjs";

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
 * Vite plugin that serves the checkout page on its paths
 * @returns {import("vite").Plugin} Plugin
 */
export function checkoutPage() {
  return {
    name: "checkout-page",
    configureServer(server) {
      server.middlewares.use(rewriteCheckoutPath);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteCheckoutPath);
    },
  };
}
