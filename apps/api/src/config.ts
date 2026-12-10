import { loadEnv } from "@wfi/server";
import { z } from "zod";

const originList = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()));

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("127.0.0.1"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
  APP_ORIGIN: z.url().optional(),
  CORS_ORIGINS: originList,
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  SMTP_URL: z.url().default("smtp://localhost:1025"),
  MAIL_FROM: z.string().min(3).default("Wait For It <no-reply@localhost>"),
  SIGN_IN_LINK_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  SESSION_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
});

export function readConfig(source?: Record<string, string | undefined>) {
  const env = loadEnv(
    schema.refine((e) => e.NODE_ENV !== "production" || e.APP_ORIGIN, {
      message: "APP_ORIGIN is missing",
      path: ["APP_ORIGIN"],
    }),
    source,
  );
  return {
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === "production",
    port: env.PORT,
    host: env.HOST,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    appOrigin: env.APP_ORIGIN ?? "http://localhost:5173",
    corsOrigins: env.CORS_ORIGINS,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
    smtpUrl: env.SMTP_URL,
    mailFrom: env.MAIL_FROM,
    signInLinkMinutes: env.SIGN_IN_LINK_MINUTES,
    sessionMaxAgeDays: env.SESSION_MAX_AGE_DAYS,
    sessionIdleDays: env.SESSION_IDLE_DAYS,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
        : null,
  };
}

export type Config = ReturnType<typeof readConfig>;
