import { sql } from "drizzle-orm";
import { bigint, check, index, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./account";
import { locks } from "./timelock";
import { bytea } from "./types";

export const vault = pgSchema("vault");

export const vaultItems = vault.table(
  "items",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: text("status", { enum: ["uploading", "locked", "deletion_pending"] }).notNull(),
    lockId: uuid("lock_id")
      .unique()
      .references(() => locks.id),
    /** Encrypted size, counted against the quota. */
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    /** Random object path; contains no user id. */
    storageKey: text("storage_key").notNull().unique(),
    contentSha256: bytea("content_sha256"),
    /** Title and kind, encrypted with M. */
    encryptedMeta: bytea("encrypted_meta"),
    /** U, encrypted with M. */
    wrappedUserShare: bytea("wrapped_user_share"),
    uploadExpiresAt: timestamp("upload_expires_at", { withTimezone: true }),
    unlockNotifiedAt: timestamp("unlock_notified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("items_status_check", sql`${t.status} in ('uploading', 'locked', 'deletion_pending')`),
    check("items_size_check", sql`${t.sizeBytes} > 0`),
    check(
      "items_uploading_check",
      sql`${t.status} <> 'uploading' or ${t.uploadExpiresAt} is not null`,
    ),
    check(
      "items_locked_check",
      sql`${t.status} <> 'locked' or (${t.lockId} is not null and ${t.encryptedMeta} is not null and ${t.wrappedUserShare} is not null and ${t.contentSha256} is not null)`,
    ),
    index("items_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("items_upload_expires_idx")
      .on(t.uploadExpiresAt)
      .where(sql`${t.status} = 'uploading'`),
  ],
);
