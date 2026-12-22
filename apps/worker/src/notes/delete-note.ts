import { escrowReleases, escrowShares, locks, noteRows, type Executor } from "@wfi/db";
import { eq } from "drizzle-orm";

/**
 * Removes a note for good, in the order the design asks: the spare copy of the time share
 * first, then the note, then its lock. Call it inside a transaction. If the note is already
 * gone, nothing happens.
 */
export async function deleteNote(tx: Executor, noteId: string): Promise<boolean> {
  const [note] = await tx
    .select({ lockId: noteRows.lockId })
    .from(noteRows)
    .where(eq(noteRows.id, noteId));
  if (!note) return false;
  await tx.delete(escrowShares).where(eq(escrowShares.lockId, note.lockId));
  await tx.delete(escrowReleases).where(eq(escrowReleases.lockId, note.lockId));
  await tx.delete(noteRows).where(eq(noteRows.id, noteId));
  await tx.delete(locks).where(eq(locks.id, note.lockId));
  return true;
}
