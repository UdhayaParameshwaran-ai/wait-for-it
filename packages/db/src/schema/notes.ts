import { sql } from "drizzle-orm";
import { check, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { locks } from "./timelock";
import { bytea } from "./types";

export const notes = pgSchema("notes");

/** A locked note for someone else. No account on either side, so there is no user column. */
export const noteRows = notes.table(
  "notes",
  {
    /** Part of the link. Random, made in the sender's browser. */
    id: uuid("id").primaryKey(),
    status: text("status", { enum: ["active", "deletion_pending"] }).notNull(),
    lockId: uuid("lock_id")
      .notNull()
      .unique()
      .references(() => locks.id),
    /** The message and both names, encrypted. */
    ciphertext: bytea("ciphertext").notNull(),
    /** SHA-256 of the private delete link's token. */
    deleteTokenHash: bytea("delete_token_hash").notNull(),
    /** First fetch on or after the reveal time. Set once, never changed. */
    openedAt: timestamp("opened_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("notes_status_check", sql`${t.status} in ('active', 'deletion_pending')`),
    check("notes_ciphertext_check", sql`octet_length(${t.ciphertext}) > 0`),
    check("notes_delete_token_hash_check", sql`octet_length(${t.deleteTokenHash}) = 32`),
  ],
);
