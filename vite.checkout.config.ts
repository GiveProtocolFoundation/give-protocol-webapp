import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import compression from "vite-plugin-compression";
import { checkoutPage } from "./scripts/vite-checkout-page.mjs";

/**
 * Builds the checkout page into the output of the main build. It is a separate
 * build so that it shares no chunk with the app: analytics, session replay and
 * wallet code cannot reach the payment page.
 */
export default defineConfig({
  plugins: [
    react(),
    checkoutPage(),
    compression({ algorithm: "gzip", ext: ".gz", filter: /checkout/ }),
  ],
  publicDir: false,
  build: {
    target: "es2020",
    minify: "terser",
    sourcemap: true,
    emptyOutDir: false,
    rollupOptions: {
      input: path.resolve(__dirname, "checkout.html"),
      output: {
        entryFileNames: "assets/checkout-[name]-[hash].js",
        chunkFileNames: "assets/checkout-[name]-[hash].js",
        assetFileNames: "assets/checkout-[name]-[hash][extname]",
      },
    },
    terserOptions: { compress: { drop_console: true, drop_debugger: true } },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  envPrefix: "VITE_",
});
