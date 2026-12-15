import { deletionRequests, type Executor } from "@wfi/db";
import { and, eq, inArray, isNull } from "drizzle-orm";

type Target = "vault_item" | "note";

const pending = (type: Target, ...ids: [string, ...string[]]) =>
  and(
    eq(deletionRequests.targetType, type),
    ids.length === 1
      ? eq(deletionRequests.targetId, ids[0])
      : inArray(deletionRequests.targetId, ids),
    isNull(deletionRequests.cancelledAt),
    isNull(deletionRequests.completedAt),
  );

/** The 7-day wait, shared by everything that can be deleted. */
export const deletionRepository = {
  async pending(db: Executor, type: Target, id: string) {
    const [row] = await db
      .select({ executeAt: deletionRequests.executeAt })
      .from(deletionRequests)
      .where(pending(type, id));
    return row ?? null;
  },

  /** When each of these ids will be deleted; ids with no deletion waiting are missing from the map. */
  async pendingFor(db: Executor, type: Target, ids: string[]) {
    if (ids.length === 0) return new Map<string, Date>();
    const rows = await db
      .select({ id: deletionRequests.targetId, executeAt: deletionRequests.executeAt })
      .from(deletionRequests)
      .where(pending(type, ids[0]!, ...ids.slice(1)));
    return new Map(rows.map((r) => [r.id, r.executeAt]));
  },

  async insert(db: Executor, row: typeof deletionRequests.$inferInsert) {
    await db.insert(deletionRequests).values(row);
  },

  /** Cancels only a wait that has not ended, so a cancel can never race the worker. */
  async cancel(db: Executor, type: Target, id: string, now: Date) {
    const existing = await this.pending(db, type, id);
    if (!existing || existing.executeAt <= now) return false;
    const cancelled = await db
      .update(deletionRequests)
      .set({ cancelledAt: now })
      .where(pending(type, id))
      .returning({ id: deletionRequests.id });
    return cancelled.length === 1;
  },
};
