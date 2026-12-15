import { escrowShares, locks, noteRows, type Db } from "@wfi/db";
import { eq } from "drizzle-orm";

/**
 * Removes a note for good, in the order the design asks: the spare copy of the time share
 * first, then the note, then its lock. Safe to repeat: if the note is already gone, nothing happens.
 */
export async function deleteNote(db: Db, noteId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [note] = await tx
      .select({ lockId: noteRows.lockId })
      .from(noteRows)
      .where(eq(noteRows.id, noteId));
    if (!note) return false;
    await tx.delete(escrowShares).where(eq(escrowShares.lockId, note.lockId));
    await tx.delete(noteRows).where(eq(noteRows.id, noteId));
    await tx.delete(locks).where(eq(locks.id, note.lockId));
    return true;
  });
}
