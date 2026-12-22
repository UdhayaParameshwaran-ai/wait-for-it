import { defineConfig } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";

/**
 * A throwaway escrow key pair for this run. The browser encrypts to the public half, the
 * worker decrypts with the private half, so emergency releases can be tested for real.
 * Nothing is stored: a new pair is made each time.
 */
const escrow = generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "der" },
  privateKeyEncoding: { type: "pkcs8", format: "der" },
});
const ESCROW_KEY_ID = "e2e-1";
/**
 * Who may answer emergency requests in tests. New for each run, or a few runs in a row would hit
 * the limit on sign-in emails per address. Test processes read this file too, and inherit the id.
 */
const runId = (process.env["E2E_RUN_ID"] ??= Date.now().toString(36));
export const E2E_REVIEWER = `e2e-reviewer-${runId}@example.com`;

/**
 * End-to-end tests run against the real stack. Before running:
 *   docker compose -f infra/compose.yaml up -d && pnpm db:migrate
 * The API and web dev servers are started here (or reused if already running).
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  retries: process.env["CI"] ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5173",
    // Locally, use the installed Chrome; CI installs Playwright's Chromium.
    channel: process.env["CI"] ? undefined : "chrome",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "pnpm --filter @wfi/api dev",
      url: "http://127.0.0.1:3000/health/ready",
      // A started-here API allows locks of seconds, so tests can open them (never in production).
      env: {
        LOCK_MIN_DAYS: "0",
        ESCROW_KEY_ID,
        ESCROW_PUBLIC_KEY: escrow.publicKey.toString("base64"),
        REVIEWER_EMAILS: E2E_REVIEWER,
        // An approved request is released after seconds, not days.
        EMERGENCY_WAIT_HOURS: "0.002",
      },
      reuseExistingServer: false,
      cwd: "../..",
    },
    {
      // The worker releases approved emergency requests. It has no web address, so wait for its log line.
      command: "pnpm --filter @wfi/worker dev",
      wait: { stdout: /worker started/ },
      env: { ESCROW_KEY_ID, ESCROW_PRIVATE_KEY: escrow.privateKey.toString("base64") },
      reuseExistingServer: false,
      cwd: "../..",
    },
    {
      // E2E_WEB=preview tests the production build with its strict Content-Security-Policy.
      command:
        process.env["E2E_WEB"] === "preview"
          ? "pnpm build && pnpm preview --port 5173"
          : "pnpm dev",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env["CI"],
      timeout: 120_000,
    },
  ],
});
