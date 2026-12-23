import { addSandbox, allowsSandbox, isCheckoutPath } from "./checkout-csp.mjs";

const META_CSP = /(http-equiv="Content-Security-Policy"\s*content=")([^"]+)/;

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
 * Vite plugin for the checkout page: local paths, and the PayPal sandbox in
 * test builds
 * @returns {import("vite").Plugin} Plugin
 */
export function checkoutPage() {
  let isSandbox = false;
  return {
    name: "checkout-page",
    configResolved(config) {
      isSandbox =
        config.command === "serve" || allowsSandbox(process.env.CONTEXT);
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
