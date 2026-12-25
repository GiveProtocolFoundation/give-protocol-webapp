import {
  addSandbox,
  allowsSandbox,
  APPLE_PAY_PATH,
  isCheckoutPath,
  LIVE_HOST,
  META_CSP,
  readApplePayFile,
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
 * Serve Apple's domain file, which the build adds to the site
 * @param {unknown} _req - Request, unused
 * @param {import("node:http").ServerResponse} res - Response
 */
function serveApplePayFile(_req, res) {
  res.setHeader("Content-Type", "application/octet-stream");
  res.end(readApplePayFile(true));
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
 * Vite plugin for the checkout page: local paths, Apple's domain file, and
 * the PayPal sandbox in test builds
 * @returns {import("vite").Plugin} Plugin
 */
export function checkoutPage() {
  let isSandbox = false;
  // The app's own build uses this plugin too, but writes no checkout files.
  let isCheckoutBuild = false;
  return {
    name: "checkout-page",
    config({ build }, { command }) {
      isCheckoutBuild = String(build?.rollupOptions?.input).endsWith(
        "checkout.html",
      );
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
      server.middlewares.use(APPLE_PAY_PATH, serveApplePayFile);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteCheckoutPath);
    },
    generateBundle() {
      if (!isCheckoutBuild) return;
      this.emitFile({
        type: "asset",
        fileName: APPLE_PAY_PATH.slice(1),
        source: readApplePayFile(isSandbox),
      });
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
