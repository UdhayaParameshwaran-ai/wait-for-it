import { escrowShares, locks, vaultItems, type Db, type Executor } from "@wfi/db";
import type { ObjectStore } from "@wfi/server";
import { eq } from "drizzle-orm";

/**
 * Step one of deleting a vault item: make it unreadable for good. The spare copy of the
 * time share goes first (our backups can no longer open it), then the stored file. Safe to
 * repeat; if the file cannot be removed it throws and the whole deletion is retried later.
 */
export async function destroyItemFile(db: Db, storage: ObjectStore, itemId: string) {
  const [item] = await db
    .select({ lockId: vaultItems.lockId, storageKey: vaultItems.storageKey })
    .from(vaultItems)
    .where(eq(vaultItems.id, itemId));
  if (!item) return;
  if (item.lockId) await db.delete(escrowShares).where(eq(escrowShares.lockId, item.lockId));
  await storage.remove(item.storageKey);
}

/** Step two: remove the rows. Call it inside the transaction that records the deletion as done. */
export async function deleteItemRows(tx: Executor, itemId: string) {
  const [item] = await tx
    .select({ lockId: vaultItems.lockId })
    .from(vaultItems)
    .where(eq(vaultItems.id, itemId));
  if (!item) return false;
  await tx.delete(vaultItems).where(eq(vaultItems.id, itemId));
  if (item.lockId) await tx.delete(locks).where(eq(locks.id, item.lockId));
  return true;
}
