import { pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
