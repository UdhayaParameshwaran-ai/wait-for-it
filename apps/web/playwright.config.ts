import { defineConfig } from "@playwright/test";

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
      env: { LOCK_MIN_DAYS: "0" },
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
