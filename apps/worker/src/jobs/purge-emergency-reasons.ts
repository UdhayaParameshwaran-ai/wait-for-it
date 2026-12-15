import { emergencyMessages, emergencyRequests } from "@wfi/db";
import { and, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;
/** Reasons can be personal, such as medical details, so they do not outlive the decision for long. */
const KEEP_DAYS = 90;

/**
 * Deletes the text of an emergency conversation 90 days after the decision (or after a
 * withdrawal). The request row and the audit trail stay, as proof of what happened.
 */
export const purgeEmergencyReasons: JobDefinition = {
  name: "purge-emergency-reasons",
  cron: "17 3 * * *",
  async run(_jobs, { db, clock, logger }) {
    const before = new Date(clock.now().getTime() - KEEP_DAYS * DAY);
    const finished = db
      .select({ id: emergencyRequests.id })
      .from(emergencyRequests)
      .where(
        or(
          and(isNotNull(emergencyRequests.decidedAt), lt(emergencyRequests.decidedAt, before)),
          and(
            inArray(emergencyRequests.status, ["cancelled"]),
            lt(emergencyRequests.updatedAt, before),
          ),
        ),
      );
    const removed = await db
      .delete(emergencyMessages)
      .where(sql`${emergencyMessages.requestId} in (${finished})`)
      .returning({ id: emergencyMessages.id });
    if (removed.length > 0)
      logger.info({ messages: removed.length }, "old emergency reasons deleted");
  },
};
