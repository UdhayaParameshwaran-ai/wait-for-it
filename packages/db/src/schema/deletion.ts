import { sql } from "drizzle-orm";
import { check, index, pgSchema, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const deletion = pgSchema("deletion");

/**
 * The record of a deletion, which outlives what it deletes. No foreign key on purpose:
 * one would block the deletion or vanish with it.
 */
export const deletionRequests = deletion.table(
  "requests",
  {
    id: uuid("id").primaryKey(),
    targetType: text("target_type", { enum: ["vault_item", "note", "account"] }).notNull(),
    targetId: uuid("target_id").notNull(),
    /** Null when a note's private delete link was used. */
    requestedBy: uuid("requested_by"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    executeAt: timestamp("execute_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    check("requests_target_type_check", sql`${t.targetType} in ('vault_item', 'note', 'account')`),
    check("requests_wait_check", sql`${t.executeAt} > ${t.requestedAt}`),
    check("requests_outcome_check", sql`${t.cancelledAt} is null or ${t.completedAt} is null`),
    uniqueIndex("requests_one_pending_idx")
      .on(t.targetType, t.targetId)
      .where(sql`${t.cancelledAt} is null and ${t.completedAt} is null`),
    index("requests_execute_at_idx")
      .on(t.executeAt)
      .where(sql`${t.cancelledAt} is null and ${t.completedAt} is null`),
  ],
);
