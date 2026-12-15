import { AuditAction, deletionRequests, recordAudit } from "@wfi/db";
import { and, eq, isNull, lte } from "drizzle-orm";
import { deleteNote } from "../notes/delete-note";
import type { JobDefinition } from "./types";

/**
 * Carries out deletions whose waiting time is over. Each request is claimed first (marked
 * completed only if it was not cancelled), so a cancel and a deletion can never both win.
 */
export const processDeletions: JobDefinition = {
  name: "process-deletions",
  cron: "* * * * *",
  async run(_jobs, { db, clock, logger }) {
    const now = clock.now();
    const due = await db
      .select({ id: deletionRequests.id, targetId: deletionRequests.targetId })
      .from(deletionRequests)
      .where(
        and(
          eq(deletionRequests.targetType, "note"),
          lte(deletionRequests.executeAt, now),
          isNull(deletionRequests.cancelledAt),
          isNull(deletionRequests.completedAt),
        ),
      )
      .limit(100);

    let done = 0;
    for (const request of due) {
      const claimed = await db
        .update(deletionRequests)
        .set({ completedAt: now })
        .where(
          and(
            eq(deletionRequests.id, request.id),
            isNull(deletionRequests.cancelledAt),
            isNull(deletionRequests.completedAt),
          ),
        )
        .returning({ id: deletionRequests.id });
      if (claimed.length === 0) continue; // cancelled in the meantime, or another run has it
      await deleteNote(db, request.targetId);
      await recordAudit(db, {
        occurredAt: now,
        actorType: "system",
        action: AuditAction.NoteDeleted,
        targetType: "note",
        targetId: request.targetId,
        outcome: "success",
      });
      done++;
    }
    if (due.length > 0) logger.info({ due: due.length, deleted: done }, "deletions processed");
  },
};
