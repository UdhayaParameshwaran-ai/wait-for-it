import { sql } from "drizzle-orm";
import { check, index, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const audit = pgSchema("audit");

export const auditEvents = audit.table(
  "events",
  {
    id: uuid("id").primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    actorType: text("actor_type", {
      enum: ["user", "owner", "system", "ai", "anonymous"],
    }).notNull(),
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: uuid("target_id"),
    outcome: text("outcome", { enum: ["success", "denied", "failed"] }).notNull(),
    requestId: text("request_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    check(
      "events_actor_type_check",
      sql`${t.actorType} in ('user', 'owner', 'system', 'ai', 'anonymous')`,
    ),
    check("events_outcome_check", sql`${t.outcome} in ('success', 'denied', 'failed')`),
    index("events_target_idx").on(t.targetType, t.targetId, t.occurredAt),
    index("events_actor_idx").on(t.actorId, t.occurredAt),
  ],
);
