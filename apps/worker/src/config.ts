import { loadEnv } from "@wfi/server";
import { z } from "zod";

const schema = z.object({
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  NOTE_OPENED_DAYS: z.coerce.number().min(0.01).max(30).default(1),
  NOTE_UNOPENED_DAYS: z.coerce.number().min(1).max(365).default(30),
  ESCROW_KEY_ID: z.string().min(1).default("dev-1"),
  /** Base64 PKCS8 of the escrow private key. Optional: without it, emergency releases wait. */
  ESCROW_PRIVATE_KEY: z.string().min(100).optional(),
  APP_ORIGIN: z.url().default("http://localhost:5173"),
  SMTP_URL: z.url().default("smtp://localhost:1025"),
  MAIL_FROM: z.string().min(3).default("Wait For It <no-reply@localhost>"),
  STORAGE_ENDPOINT: z.url(),
  STORAGE_REGION: z.string().default("us-east-1"),
  STORAGE_BUCKET: z.string().min(3).default("wfi-items"),
  STORAGE_ACCESS_KEY_ID: z.string().min(1),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
});

export function readConfig(source?: Record<string, string | undefined>) {
  const env = loadEnv(schema, source);
  return {
    databaseUrl: env.DATABASE_URL,
    logLevel: env.LOG_LEVEL,
    sessionIdleDays: env.SESSION_IDLE_DAYS,
    appOrigin: env.APP_ORIGIN,
    escrowKeys: env.ESCROW_PRIVATE_KEY ? { [env.ESCROW_KEY_ID]: env.ESCROW_PRIVATE_KEY } : null,
    noteOpenedDays: env.NOTE_OPENED_DAYS,
    noteUnopenedDays: env.NOTE_UNOPENED_DAYS,
    smtpUrl: env.SMTP_URL,
    mailFrom: env.MAIL_FROM,
    storage: {
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      bucket: env.STORAGE_BUCKET,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    },
  };
}
