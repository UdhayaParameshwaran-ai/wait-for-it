import { escrowShares, locks, users, vaultItems, type Executor } from "@wfi/db";
import { and, desc, eq, gt, ne, sql } from "drizzle-orm";

const itemColumns = {
  id: vaultItems.id,
  lockId: vaultItems.lockId,
  status: vaultItems.status,
  sizeBytes: vaultItems.sizeBytes,
  storageKey: vaultItems.storageKey,
  encryptedMeta: vaultItems.encryptedMeta,
  wrappedUserShare: vaultItems.wrappedUserShare,
  uploadExpiresAt: vaultItems.uploadExpiresAt,
  lockedAt: locks.createdAt,
  unlockAt: locks.unlockAt,
  drandChain: locks.drandChain,
  drandRound: locks.drandRound,
  tlockTimeShare: locks.tlockTimeShare,
};

export const vaultRepository = {
  /** Holds the user's row until the transaction ends, so two uploads cannot both pass the quota. */
  async lockUser(db: Executor, userId: string) {
    await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
  },

  async usedBytes(db: Executor, userId: string) {
    const [row] = await db
      .select({ total: sql<string>`coalesce(sum(${vaultItems.sizeBytes}), 0)` })
      .from(vaultItems)
      .where(eq(vaultItems.userId, userId));
    return Number(row?.total ?? 0);
  },

  async insertUploading(db: Executor, row: typeof vaultItems.$inferInsert) {
    await db.insert(vaultItems).values(row);
  },

  /** Any of the user's items, with its lock when it has one. */
  async findOwned(db: Executor, userId: string, id: string) {
    const [row] = await db
      .select(itemColumns)
      .from(vaultItems)
      .leftJoin(locks, eq(locks.id, vaultItems.lockId))
      .where(and(eq(vaultItems.id, id), eq(vaultItems.userId, userId)));
    return row ?? null;
  },

  async listLocked(db: Executor, userId: string) {
    return db
      .select(itemColumns)
      .from(vaultItems)
      .innerJoin(locks, eq(locks.id, vaultItems.lockId))
      .where(and(eq(vaultItems.userId, userId), ne(vaultItems.status, "uploading")))
      .orderBy(desc(vaultItems.createdAt), desc(vaultItems.id));
  },

  /** Changes the status only from the expected one, so a double click changes it once. */
  async setStatus(
    db: Executor,
    id: string,
    from: "locked" | "deletion_pending",
    to: "locked" | "deletion_pending",
    now: Date,
  ) {
    await db
      .update(vaultItems)
      .set({ status: to, updatedAt: now })
      .where(and(eq(vaultItems.id, id), eq(vaultItems.status, from)));
  },

  async insertLock(db: Executor, row: typeof locks.$inferInsert) {
    await db.insert(locks).values(row);
  },

  async insertEscrowShare(db: Executor, row: typeof escrowShares.$inferInsert) {
    await db.insert(escrowShares).values(row);
  },

  /** Locks the item only if it is still an unexpired upload. Returns false otherwise. */
  async markLocked(
    db: Executor,
    id: string,
    now: Date,
    change: Pick<
      typeof vaultItems.$inferInsert,
      "lockId" | "encryptedMeta" | "wrappedUserShare" | "contentSha256"
    >,
  ) {
    const updated = await db
      .update(vaultItems)
      .set({ ...change, status: "locked", uploadExpiresAt: null, updatedAt: now })
      .where(
        and(
          eq(vaultItems.id, id),
          eq(vaultItems.status, "uploading"),
          gt(vaultItems.uploadExpiresAt, now),
        ),
      )
      .returning({ id: vaultItems.id });
    return updated.length === 1;
  },
};
