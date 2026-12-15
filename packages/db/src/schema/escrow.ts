import { sql } from "drizzle-orm";
import { check, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { emergencyRequests } from "./emergency";
import { locks } from "./timelock";
import { bytea } from "./types";

export const escrow = pgSchema("escrow");

/** Our spare copy of T, encrypted in the browser to the escrow key. The api may add, never read. */
export const escrowShares = escrow.table("shares", {
  lockId: uuid("lock_id")
    .primaryKey()
    .references(() => locks.id),
  ciphertext: bytea("ciphertext").notNull(),
  escrowKeyId: text("escrow_key_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * T in plain form, kept only once opening is allowed: an approved emergency, or drand being
 * down at the unlock time. The only place a release time is stored. The api may read, never write.
 */
export const escrowReleases = escrow.table(
  "releases",
  {
    id: uuid("id").primaryKey(),
    lockId: uuid("lock_id")
      .notNull()
      .unique()
      .references(() => locks.id),
    reason: text("reason", { enum: ["emergency", "drand_unavailable"] }).notNull(),
    emergencyRequestId: uuid("emergency_request_id").references(() => emergencyRequests.id),
    timeShare: bytea("time_share").notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check(
      "releases_reason_check",
      sql`(${t.reason} = 'emergency' and ${t.emergencyRequestId} is not null)
        or (${t.reason} = 'drand_unavailable' and ${t.emergencyRequestId} is null)`,
    ),
  ],
);
