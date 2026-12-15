import {
  emergencyMessages,
  emergencyRequests,
  escrowReleases,
  locks,
  vaultItems,
  type Executor,
} from "@wfi/db";
import { and, asc, desc, eq, inArray } from "drizzle-orm";

export const live = ["submitted", "in_review", "approved"] as const;
type Status = (typeof emergencyRequests.$inferSelect)["status"];

const requestColumns = {
  id: emergencyRequests.id,
  itemId: emergencyRequests.itemId,
  status: emergencyRequests.status,
  reasonCategory: emergencyRequests.reasonCategory,
  answerDueAt: emergencyRequests.answerDueAt,
  decidedAt: emergencyRequests.decidedAt,
  releaseAt: emergencyRequests.releaseAt,
  createdAt: emergencyRequests.createdAt,
  ownerId: vaultItems.userId,
  itemLockedAt: locks.createdAt,
  itemUnlockAt: locks.unlockAt,
  itemStatus: vaultItems.status,
};

export const emergencyRepository = {
  /** The newest request for an item, live or ended. */
  async latestForItem(db: Executor, itemId: string) {
    const [row] = await db
      .select(requestColumns)
      .from(emergencyRequests)
      .innerJoin(vaultItems, eq(vaultItems.id, emergencyRequests.itemId))
      .innerJoin(locks, eq(locks.id, vaultItems.lockId))
      .where(eq(emergencyRequests.itemId, itemId))
      .orderBy(desc(emergencyRequests.createdAt), desc(emergencyRequests.id))
      .limit(1);
    return row ?? null;
  },

  async find(db: Executor, id: string) {
    const [row] = await db
      .select(requestColumns)
      .from(emergencyRequests)
      .innerJoin(vaultItems, eq(vaultItems.id, emergencyRequests.itemId))
      .innerJoin(locks, eq(locks.id, vaultItems.lockId))
      .where(eq(emergencyRequests.id, id));
    return row ?? null;
  },

  /** The requests that need a reviewer's attention, oldest first. */
  async queue(db: Executor) {
    return db
      .select(requestColumns)
      .from(emergencyRequests)
      .innerJoin(vaultItems, eq(vaultItems.id, emergencyRequests.itemId))
      .innerJoin(locks, eq(locks.id, vaultItems.lockId))
      .where(inArray(emergencyRequests.status, ["submitted", "in_review"]))
      .orderBy(asc(emergencyRequests.createdAt), asc(emergencyRequests.id));
  },

  async messages(db: Executor, requestId: string) {
    return db
      .select({
        author: emergencyMessages.author,
        body: emergencyMessages.body,
        createdAt: emergencyMessages.createdAt,
      })
      .from(emergencyMessages)
      .where(eq(emergencyMessages.requestId, requestId))
      .orderBy(asc(emergencyMessages.createdAt), asc(emergencyMessages.id));
  },

  async insertRequest(db: Executor, row: typeof emergencyRequests.$inferInsert) {
    const inserted = await db
      .insert(emergencyRequests)
      .values(row)
      .onConflictDoNothing()
      .returning({ id: emergencyRequests.id });
    return inserted.length === 1;
  },

  async insertMessage(db: Executor, row: typeof emergencyMessages.$inferInsert) {
    await db.insert(emergencyMessages).values(row);
  },

  /** Moves a request only from one of the expected statuses, so two clicks decide once. */
  async transition(
    db: Executor,
    id: string,
    from: readonly Status[],
    change: Partial<typeof emergencyRequests.$inferInsert> & { updatedAt: Date },
  ) {
    const updated = await db
      .update(emergencyRequests)
      .set(change)
      .where(and(eq(emergencyRequests.id, id), inArray(emergencyRequests.status, [...from])))
      .returning({ id: emergencyRequests.id });
    return updated.length === 1;
  },

  async releaseFor(db: Executor, lockId: string) {
    const [row] = await db
      .select({ timeShare: escrowReleases.timeShare })
      .from(escrowReleases)
      .where(eq(escrowReleases.lockId, lockId));
    return row ?? null;
  },
};
