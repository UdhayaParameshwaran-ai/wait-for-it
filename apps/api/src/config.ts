import { loadEnv } from "@wfi/server";
import { z } from "zod";

/** A starting point. The owner changes the list with EMERGENCY_REASONS, no release needed. */
const DEFAULT_EMERGENCY_REASONS = [
  { id: "medical", label: "Medical emergency" },
  { id: "safety", label: "Personal safety" },
  { id: "account_hacked", label: "Account hacked or stolen" },
  { id: "legal", label: "Legal duty or court order" },
  { id: "essential_access", label: "Essential access (money, housing, work)" },
  { id: "family_crisis", label: "Family crisis" },
];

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

/** Addresses, ranges, or a named range. Never "everyone": then anybody could fake their address. */
const proxyAddress = z.union([
  z.enum(["loopback", "linklocal", "uniquelocal"]),
  z.ipv4(),
  z.ipv6(),
  z.cidrv4(),
  z.cidrv6(),
]);

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("127.0.0.1"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.url(),
  APP_ORIGIN: z.url().optional(),
  CORS_ORIGINS: originList,
  /** Our own proxies. Only they are believed about a visitor's address, which limits count by. */
  TRUSTED_PROXIES: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(proxyAddress)),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  SMTP_URL: z.url().default("smtp://localhost:1025"),
  MAIL_FROM: z.string().min(3).default("Wait For It <no-reply@localhost>"),
  SIGN_IN_LINK_MINUTES: z.coerce.number().int().min(5).max(60).default(15),
  SESSION_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  // Object storage for encrypted files (MinIO locally).
  STORAGE_ENDPOINT: z.url(),
  STORAGE_REGION: z.string().default("us-east-1"),
  STORAGE_BUCKET: z.string().min(3).default("wfi-items"),
  STORAGE_ACCESS_KEY_ID: z.string().min(1),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
  // The public half of the escrow key; the private half lives only in the key service.
  ESCROW_KEY_ID: z.string().min(1),
  ESCROW_PUBLIC_KEY: z.base64().min(100),
  VAULT_MAX_FILE_MB: z.coerce.number().positive().default(25),
  VAULT_QUOTA_MB: z.coerce.number().positive().default(100),
  // 0 is for end-to-end tests only, and refused in production.
  LOCK_MIN_DAYS: z.coerce.number().int().min(0).default(1),
  LOCK_MAX_DAYS: z.coerce.number().int().min(1).default(3650),
  UPLOAD_LINK_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  EMERGENCY_REASONS: z
    .string()
    .default(JSON.stringify(DEFAULT_EMERGENCY_REASONS))
    .transform((text, ctx) => {
      try {
        return z
          .array(
            z.object({ id: z.string().regex(/^[a-z_]{2,40}$/), label: z.string().min(2).max(80) }),
          )
          .min(1)
          .parse(JSON.parse(text));
      } catch {
        ctx.addIssue({
          code: "custom",
          message: 'Must be a JSON list like [{"id":"medical","label":"Medical emergency"}]',
        });
        return z.NEVER;
      }
    }),
  EMERGENCY_WAIT_HOURS: z.coerce.number().min(0.001).max(720).default(72),
  EMERGENCY_ANSWER_HOURS: z.coerce.number().min(1).max(720).default(24),
  REVIEWER_EMAILS: z
    .string()
    .default("")
    .transform((v) =>
      v
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  NOTE_MAX_BYTES: z.coerce.number().int().min(1000).max(60_000).default(20_000),
  NOTE_OPENED_DAYS: z.coerce.number().min(0.01).max(30).default(1),
  NOTE_UNOPENED_DAYS: z.coerce.number().min(1).max(365).default(30),
  DELETION_WAIT_DAYS: z.coerce.number().min(0).max(30).default(7),
  NOTE_CREATES_PER_HOUR: z.coerce.number().int().positive().default(20),
});

export function readConfig(source?: Record<string, string | undefined>) {
  const env = loadEnv(
    schema
      .refine((e) => e.NODE_ENV !== "production" || e.APP_ORIGIN, {
        message: "APP_ORIGIN is missing",
        path: ["APP_ORIGIN"],
      })
      .refine((e) => e.NODE_ENV !== "production" || e.LOCK_MIN_DAYS >= 1, {
        message: "must be at least 1 in production",
        path: ["LOCK_MIN_DAYS"],
      })
      .refine((e) => e.LOCK_MAX_DAYS >= e.LOCK_MIN_DAYS, {
        message: "must be at least LOCK_MIN_DAYS",
        path: ["LOCK_MAX_DAYS"],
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
    trustedProxies: env.TRUSTED_PROXIES,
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
    storage: {
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      bucket: env.STORAGE_BUCKET,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    },
    escrow: { keyId: env.ESCROW_KEY_ID, publicKey: env.ESCROW_PUBLIC_KEY },
    emergency: {
      reasons: env.EMERGENCY_REASONS,
      waitHours: env.EMERGENCY_WAIT_HOURS,
      answerHours: env.EMERGENCY_ANSWER_HOURS,
      reviewerEmails: env.REVIEWER_EMAILS,
    },
    notes: {
      maxBytes: env.NOTE_MAX_BYTES,
      openedDays: env.NOTE_OPENED_DAYS,
      unopenedDays: env.NOTE_UNOPENED_DAYS,
      deletionWaitDays: env.DELETION_WAIT_DAYS,
      createsPerHour: env.NOTE_CREATES_PER_HOUR,
    },
    vault: {
      maxFileBytes: Math.floor(env.VAULT_MAX_FILE_MB * 1024 * 1024),
      quotaBytes: Math.floor(env.VAULT_QUOTA_MB * 1024 * 1024),
      minLockDays: env.LOCK_MIN_DAYS,
      maxLockDays: env.LOCK_MAX_DAYS,
      uploadLinkMinutes: env.UPLOAD_LINK_MINUTES,
    },
  };
}

export type Config = ReturnType<typeof readConfig>;
