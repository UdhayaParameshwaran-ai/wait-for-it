import { DRAND_RELAYS } from "./src/shared/crypto/drand-relays";

/** Sent with every page, in development and production. */
export const baseHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

/**
 * The strict policy production uses. infra/web/Caddyfile sends the same text (a test compares
 * them), with the storage address filled in from STORAGE_ORIGIN when the server starts.
 */
export const contentSecurityPolicy = (storageOrigin: string) =>
  [
    "default-src 'self'",
    // hash-wasm runs Argon2id as WebAssembly, which needs wasm-unsafe-eval (not unsafe-eval).
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    // Encrypted files go straight between the browser and object storage.
    `connect-src 'self' ${storageOrigin} ${DRAND_RELAYS.join(" ")}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
