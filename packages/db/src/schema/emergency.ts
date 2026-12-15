import { sql } from "drizzle-orm";
import { check, index, pgSchema, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./account";
import { vaultItems } from "./vault";

export const emergency = pgSchema("emergency");

const activeStatuses = sql`('submitted', 'in_review', 'approved')`;

/**
 * A request to open an item before its date. The requester is the item's owner, found through
 * the item, so there is no user column to disagree with it.
 */
export const emergencyRequests = emergency.table(
  "requests",
  {
    id: uuid("id").primaryKey(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => vaultItems.id, { onDelete: "restrict" }),
    status: text("status", {
      enum: ["submitted", "in_review", "approved", "refused", "cancelled", "released"],
    }).notNull(),
    /** One of the configured valid reasons. */
    reasonCategory: text("reason_category").notNull(),
    /** Submission time plus the answer promise (one day); drives the queue and the overdue alert. */
    answerDueAt: timestamp("answer_due_at", { withTimezone: true }).notNull(),
    aiRecommendation: text("ai_recommendation", { enum: ["approve", "refuse", "unsure"] }),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    /** Approval time plus the waiting period: when the release is due. */
    releaseAt: timestamp("release_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "requests_status_check",
      sql`${t.status} in ('submitted', 'in_review', 'approved', 'refused', 'cancelled', 'released')`,
    ),
    check(
      "requests_decision_check",
      sql`(${t.status} not in ('approved', 'refused', 'released') or ${t.decidedBy} is not null)
        and (${t.status} not in ('approved', 'released') or ${t.releaseAt} is not null)`,
    ),
    // One live request per item stops someone flooding the reviewer with repeats.
    uniqueIndex("requests_one_active_idx")
      .on(t.itemId)
      .where(sql`${t.status} in ${activeStatuses}`),
    index("requests_queue_idx").on(t.status, t.answerDueAt),
  ],
);

/** The conversation of a review. Text can be personal, so it is deleted a while after the decision. */
export const emergencyMessages = emergency.table(
  "messages",
  {
    id: uuid("id").primaryKey(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => emergencyRequests.id, { onDelete: "cascade" }),
    author: text("author", { enum: ["user", "reviewer", "ai"] }).notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("messages_author_check", sql`${t.author} in ('user', 'reviewer', 'ai')`),
    index("messages_request_idx").on(t.requestId, t.createdAt),
  ],
);
