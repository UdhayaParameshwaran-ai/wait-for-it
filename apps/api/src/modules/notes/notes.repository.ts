import { deletionRequests, escrowShares, locks, noteRows, type Executor } from "@wfi/db";
import { and, eq, isNull, sql } from "drizzle-orm";

const columns = {
  id: noteRows.id,
  status: noteRows.status,
  ciphertext: noteRows.ciphertext,
  deleteTokenHash: noteRows.deleteTokenHash,
  openedAt: noteRows.openedAt,
  unlockAt: locks.unlockAt,
  drandRound: locks.drandRound,
  tlockTimeShare: locks.tlockTimeShare,
};

const pending = (noteId: string) =>
  and(
    eq(deletionRequests.targetType, "note"),
    eq(deletionRequests.targetId, noteId),
    isNull(deletionRequests.cancelledAt),
    isNull(deletionRequests.completedAt),
  );

export const notesRepository = {
  async find(db: Executor, id: string) {
    const [row] = await db
      .select(columns)
      .from(noteRows)
      .innerJoin(locks, eq(locks.id, noteRows.lockId))
      .where(eq(noteRows.id, id));
    return row ?? null;
  },

  async insertLock(db: Executor, row: typeof locks.$inferInsert) {
    await db.insert(locks).values(row);
  },

  async insertEscrowShare(db: Executor, row: typeof escrowShares.$inferInsert) {
    await db.insert(escrowShares).values(row);
  },

  /** Returns false when a note with this id already exists. */
  async insert(db: Executor, row: typeof noteRows.$inferInsert) {
    const inserted = await db
      .insert(noteRows)
      .values(row)
      .onConflictDoNothing()
      .returning({ id: noteRows.id });
    return inserted.length === 1;
  },

  /** Sets the first-opened time only if it is still empty, so later visits never extend the day. */
  async markOpened(db: Executor, id: string, now: Date) {
    await db
      .update(noteRows)
      .set({ openedAt: sql`coalesce(${noteRows.openedAt}, ${now.toISOString()}::timestamptz)` })
      .where(eq(noteRows.id, id));
    const [row] = await db
      .select({ openedAt: noteRows.openedAt })
      .from(noteRows)
      .where(eq(noteRows.id, id));
    return row!.openedAt!;
  },

  /** Changes the status only from the expected one, so a double click changes it once. */
  async setStatus(
    db: Executor,
    id: string,
    from: "active" | "deletion_pending",
    to: "active" | "deletion_pending",
  ) {
    const updated = await db
      .update(noteRows)
      .set({ status: to })
      .where(and(eq(noteRows.id, id), eq(noteRows.status, from)))
      .returning({ id: noteRows.id });
    return updated.length === 1;
  },

  async pendingDeletion(db: Executor, noteId: string) {
    const [row] = await db
      .select({ executeAt: deletionRequests.executeAt })
      .from(deletionRequests)
      .where(pending(noteId));
    return row ?? null;
  },

  async insertDeletion(db: Executor, row: typeof deletionRequests.$inferInsert) {
    await db.insert(deletionRequests).values(row);
  },

  async cancelDeletion(db: Executor, noteId: string, now: Date) {
    const cancelled = await db
      .update(deletionRequests)
      .set({ cancelledAt: now })
      .where(pending(noteId))
      .returning({ id: deletionRequests.id });
    return cancelled.length === 1;
  },
};
