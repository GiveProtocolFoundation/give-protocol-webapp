import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import compression from "vite-plugin-compression";

const lazyOnlyCache = new Map<string, boolean>();

type ModuleInfoLookup = (_id: string) => {
  importers: readonly string[];
  dynamicImporters: readonly string[];
} | null;

/**
 * Walk a dependency's static importers. It is lazy-only when every static import
 * path ends at a dynamic import() rather than at eagerly loaded code. A cycle is
 * not evidence either way, so a module already on the walk counts as lazy-only.
 * @param id - Module id
 * @param getModuleInfo - Rollup module graph lookup
 * @param walk - Results and in-progress markers for this walk
 * @returns True when the module is only reachable through dynamic imports
 */
function walkImporters(
  id: string,
  getModuleInfo: ModuleInfoLookup,
  walk: Map<string, boolean>,
): boolean {
  if (lazyOnlyCache.get(id) === false) return false;
  if (!id.includes("node_modules")) return false;
  const known = walk.get(id);
  if (known !== undefined) return known;
  walk.set(id, true);
  const info = getModuleInfo(id);
  const result =
    info !== null &&
    (info.importers.length > 0 || info.dynamicImporters.length > 0) &&
    info.importers.every((importer) =>
      walkImporters(importer, getModuleInfo, walk),
    );
  walk.set(id, result);
  // A "no" never depends on the cycle assumption, so it is safe to keep.
  if (!result) lazyOnlyCache.set(id, false);
  return result;
}

/**
 * Whether a dependency is loaded only through dynamic import(), such as the
 * WalletConnect SDK, which loads when a donor picks WalletConnect.
 * @param id - Module id
 * @param getModuleInfo - Rollup module graph lookup
 * @returns True when the module should stay out of the eager vendor chunk
 */
function isLazyOnlyDependency(
  id: string,
  getModuleInfo: ModuleInfoLookup,
): boolean {
  const cached = lazyOnlyCache.get(id);
  if (cached !== undefined) return cached;
  const result = walkImporters(id, getModuleInfo, new Map());
  lazyOnlyCache.set(id, result);
  return result;
}

export default defineConfig(({ mode }) => {
  // Optional Supabase reverse proxy for Cypress E2E runs (GIV-921).
  // Some sandboxed browsers launched by Cypress cannot open connections to
  // arbitrary localhost ports (e.g. the local Supabase stack on 54321) even
  // though the dev server on 5173 is reachable.  When
  // E2E_SUPABASE_PROXY_TARGET is set, /sb/* is proxied to the Supabase API,
  // so the app can be pointed at http://localhost:5173/sb via
  // VITE_SUPABASE_URL and all traffic stays same-origin.
  const supabaseProxyTarget = process.env.E2E_SUPABASE_PROXY_TARGET;
  const supabaseProxy = supabaseProxyTarget
    ? {
        "/sb": {
          target: supabaseProxyTarget,
          changeOrigin: true,
          rewrite: (p: string) => p.replace(/^\/sb/, ""),
        },
      }
    : undefined;

  return {
    plugins: [
      react(),
      // The Android shell serves dist/ from APK assets, where aapt2 treats
      // foo.js and foo.js.gz as the same asset and fails the merge.
      ...(mode === "android"
        ? []
        : [
            compression({
              algorithm: "gzip",
              ext: ".gz",
            }),
          ]),
    ],
    build: {
      target: "es2020",
      minify: mode === "production" ? "terser" : false,
      sourcemap: true,
      reportCompressedSize: true,
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id, { getModuleInfo }) {
            if (id.includes("node_modules")) {
              // Dependencies reached only through dynamic import() (WalletConnect
              // and its wallet picker, Safe, Ledger) keep their own lazy chunks
              // instead of joining the eager vendor chunk.
              if (isLazyOnlyDependency(id, getModuleInfo)) {
                return undefined;
              }
              if (
                id.includes("react") ||
                id.includes("react-dom") ||
                id.includes("react-router-dom")
              ) {
                return "vendor-react";
              }
              if (id.includes("@polkadot")) {
                return "vendor-web3";
              }
              if (
                id.includes("lucide-react") ||
                id.includes("clsx") ||
                id.includes("tailwind-merge")
              ) {
                return "vendor-ui";
              }
              if (id.includes("@supabase")) {
                return "vendor-supabase";
              }
              return "vendor";
            }
            return undefined;
          },
        },
      },
      terserOptions: {
        compress: {
          drop_console: mode === "production",
          drop_debugger: mode === "production",
        },
      },
    },
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        buffer: "buffer/",
      },
    },
    // Local only by default. To test from a phone: npm run dev:spa -- --host
    server: {
      port: 5173,
      strictPort: true,
      proxy: supabaseProxy,
    },
    preview: {
      port: 4173,
      strictPort: true,
      proxy: supabaseProxy,
    },
    esbuild: {
      target: "es2020",
    },
    envDir: ".",
    envPrefix: "VITE_",
    mode: mode === "app" ? "app" : "production",
    define: {
      "globalThis.Buffer": "globalThis.Buffer",
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-router-dom",
        "@supabase/supabase-js",
        "ethers",
        "viem",
        "buffer",
      ],
    },
    ssr: {
      noExternal: ["react-router-dom", "@supabase/supabase-js"],
    },
  };
});
