/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = "http://127.0.0.1:3000";
// Encrypted files go straight between the browser and object storage (MinIO locally).
const STORAGE_ORIGIN = process.env["WFI_STORAGE_ORIGIN"] ?? "http://127.0.0.1:9000";
// Public drand relays: keep in step with src/shared/crypto/drand.ts.
const DRAND_RELAYS = [
  "https://api.drand.sh",
  "https://drand.cloudflare.com",
  "https://api2.drand.sh",
  "https://api3.drand.sh",
];

const baseHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

// The strict policy production uses. Hosting must send the same header, with its own storage origin.
const strictCsp = [
  "default-src 'self'",
  // hash-wasm runs Argon2id as WebAssembly, which needs wasm-unsafe-eval (not unsafe-eval).
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  `connect-src 'self' ${STORAGE_ORIGIN} ${DRAND_RELAYS.join(" ")}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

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
