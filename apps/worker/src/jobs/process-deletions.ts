import { AuditAction, deletionRequests, recordAudit } from "@wfi/db";
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { deleteNote } from "../notes/delete-note";
import { deleteItemRows, destroyItemFile } from "../vault/delete-item";
import type { JobDefinition } from "./types";

/**
 * Carries out deletions whose waiting time is over. For each one, the request is marked
 * completed (only if it was not cancelled) in the same transaction that removes the data,
 * so it is never marked done while data remains. A failure leaves it open for the next run.
 * The API refuses to cancel once the wait is over, so a cancel cannot race this job.
 */
export const processDeletions: JobDefinition = {
  name: "process-deletions",
  cron: "* * * * *",
  async run(_jobs, { db, clock, logger, storage }) {
    const now = clock.now();
    const due = await db
      .select({
        id: deletionRequests.id,
        targetType: deletionRequests.targetType,
        targetId: deletionRequests.targetId,
      })
      .from(deletionRequests)
      .where(
        and(
          inArray(deletionRequests.targetType, ["note", "vault_item"]),
          lte(deletionRequests.executeAt, now),
          isNull(deletionRequests.cancelledAt),
          isNull(deletionRequests.completedAt),
        ),
      )
      .limit(100);

    let done = 0;
    let failed = 0;
    for (const request of due) {
      try {
        // Key material and the stored file go first, outside the transaction (storage is not transactional).
        if (request.targetType === "vault_item")
          await destroyItemFile(db, storage, request.targetId);

        const completed = await db.transaction(async (tx) => {
          const claimed = await tx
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
          if (claimed.length === 0) return false;
          if (request.targetType === "note") await deleteNote(tx, request.targetId);
          else await deleteItemRows(tx, request.targetId);
          await recordAudit(tx, {
            occurredAt: now,
            actorType: "system",
            action:
              request.targetType === "note" ? AuditAction.NoteDeleted : AuditAction.ItemDeleted,
            targetType: request.targetType,
            targetId: request.targetId,
            outcome: "success",
          });
          return true;
        });
        if (completed) done++;
      } catch (error) {
        failed++;
        logger.error({ err: error, deletionId: request.id }, "deletion failed, will retry");
      }
    }
    if (due.length > 0)
      logger.info({ due: due.length, deleted: done, failed }, "deletions processed");
  },
};
