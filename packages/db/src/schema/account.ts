import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { bytea, citext } from "./types";

export const account = pgSchema("account");

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = account.table(
  "users",
  {
    id: uuid("id").primaryKey(),
    email: citext("email").notNull().unique(),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    role: text("role", { enum: ["user", "owner"] })
      .notNull()
      .default("user"),
    vaultSetupAt: timestamp("vault_setup_at", { withTimezone: true }),
    lastRecoveryCheckAt: timestamp("last_recovery_check_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("users_role_check", sql`${t.role} in ('user', 'owner')`)],
);

export const authIdentities = account.table(
  "auth_identities",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: ["email", "google"] }).notNull(),
    providerSubject: text("provider_subject"),
    createdAt: createdAt(),
  },
  (t) => [
    check("auth_identities_provider_check", sql`${t.provider} in ('email', 'google')`),
    check(
      "auth_identities_subject_check",
      sql`(${t.provider} = 'google') = (${t.providerSubject} is not null)`,
    ),
    unique("auth_identities_provider_subject_key").on(t.provider, t.providerSubject),
    unique("auth_identities_user_provider_key").on(t.userId, t.provider),
  ],
);

export const signInTokens = account.table(
  "sign_in_tokens",
  {
    tokenHash: bytea("token_hash").primaryKey(),
    email: citext("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("sign_in_tokens_expires_at_idx").on(t.expiresAt),
    index("sign_in_tokens_email_idx").on(t.email, t.createdAt),
  ],
);

export const sessions = account.table(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    tokenHash: bytea("token_hash").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    recentAuthAt: timestamp("recent_auth_at", { withTimezone: true }).notNull(),
    deviceLabel: text("device_label").notNull(),
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ],
);

export const vaultKeys = account.table("vault_keys", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  kdfAlgorithm: text("kdf_algorithm", { enum: ["argon2id"] }).notNull(),
  kdfParams: jsonb("kdf_params")
    .$type<{ memoryKib: number; iterations: number; parallelism: number }>()
    .notNull(),
  kdfSalt: bytea("kdf_salt").notNull(),
  masterKeyByPassword: bytea("master_key_by_password").notNull(),
  masterKeyByRecovery: bytea("master_key_by_recovery").notNull(),
  passwordProofHash: bytea("password_proof_hash").notNull(),
  /** Slow hash of the recovery-code proof. Null for a vault made before the proof existed. */
  recoveryProofHash: bytea("recovery_proof_hash"),
  keyVersion: integer("key_version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
