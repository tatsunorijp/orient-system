import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export function uiPlugins() {
  return [react(), tailwindcss()];
}

function localHttps() {
  const { MANAGER_TLS_CERT: cert, MANAGER_TLS_KEY: key } = process.env;
  if (!cert && !key) return;
  if (!cert || !key)
    throw new Error("Set both MANAGER_TLS_CERT and MANAGER_TLS_KEY.");
  return {
    host: "localhost",
    port: 5173,
    strictPort: true,
    https: { cert: readFileSync(cert), key: readFileSync(key) },
  };
}

export default defineConfig(({ command, isPreview, mode }) => ({
  plugins: uiPlugins(),
  // Staging receives only generated assets and a validated public API origin.
  publicDir: mode === "staging" ? false : "public",
  envDir: mode === "staging" ? false : undefined,
  server:
    command === "serve" && !isPreview && mode === "development"
      ? localHttps()
      : undefined,
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
}));
