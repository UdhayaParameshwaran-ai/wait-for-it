/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { baseHeaders, contentSecurityPolicy } from "./security-headers";

const API = "http://127.0.0.1:3000";
// Encrypted files go straight between the browser and object storage (MinIO locally).
const STORAGE_ORIGIN = process.env["WFI_STORAGE_ORIGIN"] ?? "http://127.0.0.1:9000";
const strictCsp = contentSecurityPolicy(STORAGE_ORIGIN);

// The dev server injects an inline script and styles and uses a WebSocket for reloads.
const devCsp = strictCsp
  .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
  .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
  .replace("connect-src 'self'", "connect-src 'self' ws://localhost:5173");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    headers: { ...baseHeaders, "Content-Security-Policy": devCsp },
    // The browser only ever talks to its own origin, so cookies stay first-party.
    proxy: { "/v1": API, "/health": API },
  },
  preview: {
    port: 4173,
    strictPort: true,
    headers: { ...baseHeaders, "Content-Security-Policy": strictCsp },
    proxy: { "/v1": API, "/health": API },
  },
  build: { sourcemap: true },
  worker: { format: "es" },
  test: { environment: "jsdom", include: ["src/**/*.test.{ts,tsx}"] },
});
