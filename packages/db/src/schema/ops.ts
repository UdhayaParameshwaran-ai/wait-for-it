import { boolean, index, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const ops = pgSchema("ops");

/**
 * One row per problem we alert about, so a problem that lasts raises one alert, not one a minute.
 * `resolved_at` is set when it clears; if it comes back, the row is raised again.
 */
export const opsAlerts = ops.table("alerts", {
  key: text("key").primaryKey(),
  raisedAt: timestamp("raised_at", { withTimezone: true }).notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  /** Plain words about the problem. Never personal data. */
  detail: text("detail").notNull(),
});

/** The history of automatic checks (drand health), pruned after a week. */
export const opsChecks = ops.table(
  "checks",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    ok: boolean("ok").notNull(),
    detail: text("detail").notNull().default(""),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("checks_name_time_idx").on(t.name, t.checkedAt.desc())],
);
