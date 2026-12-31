import stylex from "@stylexjs/unplugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Vite runs this file in Node; the app's own types leave Node's out, so only the one global used here is declared.
declare const process: { env: Record<string, string | undefined> };

// StyleX goes before React's plugin, to keep Fast Refresh (stylexjs.com/docs/learn/installation/vite/vite-react).
const modern = (version: number) => version << 16;
export default defineConfig(({ command }) => ({
  plugins: [
    stylex.vite({
      useCSSLayers: false,
      lightningcssOptions: { errorRecovery: command === "serve", targets: { chrome: modern(120), firefox: modern(128), safari: modern(17) } },
    }),
    react(),
  ],
  resolve: { alias: { "@rein": new URL("./src", import.meta.url).pathname }, dedupe: ["react", "react-dom", "react-router", "mobx", "mobx-react-lite", "luic", "@stylexjs/stylex"] },
  optimizeDeps: { exclude: ["luic"] },
  server: {
    // While building, Vite serves the app with hot reload and hands every call of rein's to the rein on REIN
    // (default 8790), except a page itself, which is the app: the usual way to put an API behind a dev server.
    proxy: {
      "^/(?!@|src/|node_modules/|fonts/|favicon|virtual:|\\?token=).*": {
        target: process.env.REIN ?? "http://127.0.0.1:8790",
        ws: true,
        bypass: (req) => (req.headers.accept?.includes("text/html") ? "/index.html" : undefined),
      },
    },
  },
}));
