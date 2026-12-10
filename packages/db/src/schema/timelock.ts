import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  pgSchema,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const timelock = pgSchema("timelock");

/** One per vault item or note. Written once, never changed, deleted with its owner. */
export const locks = timelock.table(
  "locks",
  {
    id: uuid("id").primaryKey(),
    formatVersion: smallint("format_version").notNull(),
    /** T, time-locked to the drand round (armored text from tlock). */
    tlockTimeShare: text("tlock_time_share").notNull(),
    drandChain: text("drand_chain").notNull(),
    drandRound: bigint("drand_round", { mode: "number" }).notNull(),
    unlockAt: timestamp("unlock_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("locks_unlock_after_created_check", sql`${t.unlockAt} > ${t.createdAt}`),
    index("locks_unlock_at_idx").on(t.unlockAt),
  ],
);
