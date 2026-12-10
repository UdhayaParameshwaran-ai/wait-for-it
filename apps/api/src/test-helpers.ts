import { createLogger } from "@wfi/server";
import { Writable } from "node:stream";
import { buildApp, type AppDeps } from "./app";

/** Builds the app with silent logs and a healthy fake database unless overridden. */
export function testApp(overrides: Partial<AppDeps> = {}) {
  const silent = new Writable({ write: (_c, _e, done) => done() });
  return buildApp({
    config: {
      isProduction: false,
      corsOrigins: ["http://localhost:5173"],
      rateLimitPerMinute: 1000,
    },
    logger: createLogger({ level: "info", name: "test" }, silent),
    database: { ping: async () => {} },
    ...overrides,
  });
}
