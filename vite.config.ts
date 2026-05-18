import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const apiProxy = {
  "/api": {
    target: "http://127.0.0.1:5000",
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api/, ""),
  },
} as const;

// https://vitejs.dev/config/
// If the built app shows a blank page, assets may be loading from the wrong path. Set VITE_BASE in .env:
//   VITE_BASE=./          → relative URLs (subfolders, some static hosts)
//   VITE_BASE=/repo/    → GitHub Pages project site
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  server: {
    host: "::",
    port: 8080,
    /** Same-origin `/api` → Flask (see src/lib/apiBase.ts). */
    proxy: apiProxy,
  },
  /** `vite preview`: proxy matches dev so `/api` + local Flask works. */
  preview: {
    port: 4173,
    proxy: apiProxy,
  },
  plugins: [
    react(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
