import { loadEnv } from "@wfi/server";
import { z } from "zod";

const schema = z.object({
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
});

export function readConfig(source?: Record<string, string | undefined>) {
  const env = loadEnv(schema, source);
  return { databaseUrl: env.DATABASE_URL, logLevel: env.LOG_LEVEL };
}
