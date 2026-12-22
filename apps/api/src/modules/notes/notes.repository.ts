import { escrowShares, locks, noteRows, type Executor } from "@wfi/db";
import { and, eq, sql } from "drizzle-orm";

const columns = {
  id: noteRows.id,
  status: noteRows.status,
  lockId: noteRows.lockId,
  ciphertext: noteRows.ciphertext,
  deleteTokenHash: noteRows.deleteTokenHash,
  openedAt: noteRows.openedAt,
  unlockAt: locks.unlockAt,
  drandRound: locks.drandRound,
  tlockTimeShare: locks.tlockTimeShare,
};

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
};
