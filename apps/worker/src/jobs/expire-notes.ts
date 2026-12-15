import { AuditAction, locks, noteRows, recordAudit } from "@wfi/db";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { deleteNote } from "../notes/delete-note";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/**
 * A note lives one day after it was first opened, or 30 days after its reveal if nobody
 * opened it (both are settings). The API already stops serving it at that moment; this
 * removes what is stored.
 */
export const expireNotes: JobDefinition = {
  name: "expire-notes",
  cron: "*/15 * * * *",
  async run(_jobs, { db, clock, logger, config }) {
    const now = clock.now();
    const openedBefore = new Date(now.getTime() - config.noteOpenedDays * DAY);
    const unlockedBefore = new Date(now.getTime() - config.noteUnopenedDays * DAY);
    const expired = await db
      .select({ id: noteRows.id })
      .from(noteRows)
      .innerJoin(locks, eq(locks.id, noteRows.lockId))
      .where(
        or(
          lte(noteRows.openedAt, openedBefore),
          and(isNull(noteRows.openedAt), lte(locks.unlockAt, unlockedBefore)),
        ),
      )
      .limit(200);

    let removed = 0;
    for (const note of expired) {
      const done = await db.transaction(async (tx) => {
        if (!(await deleteNote(tx, note.id))) return false;
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "system",
          action: AuditAction.NoteExpired,
          targetType: "note",
          targetId: note.id,
          outcome: "success",
        });
        return true;
      });
      if (done) removed++;
    }
    if (expired.length > 0) logger.info({ expired: removed }, "notes expired");
  },
};
