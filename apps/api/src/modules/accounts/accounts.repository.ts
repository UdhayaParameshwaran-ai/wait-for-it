import { users, vaultKeys, type Executor } from "@wfi/db";
import { and, eq, sql } from "drizzle-orm";

export const accountsRepository = {
  /** Returns false when the user already has keys. */
  async insert(db: Executor, row: typeof vaultKeys.$inferInsert) {
    const inserted = await db
      .insert(vaultKeys)
      .values(row)
      .onConflictDoNothing()
      .returning({ userId: vaultKeys.userId });
    return inserted.length === 1;
  },

  async find(db: Executor, userId: string) {
    const [row] = await db.select().from(vaultKeys).where(eq(vaultKeys.userId, userId));
    return row ?? null;
  },

  /** Replaces the password-wrapped key only if nobody changed it since expectedVersion. */
  async replacePasswordKey(
    db: Executor,
    userId: string,
    expectedVersion: number,
    change: Pick<
      typeof vaultKeys.$inferInsert,
      "kdfParams" | "kdfSalt" | "masterKeyByPassword" | "passwordProofHash" | "updatedAt"
    >,
  ) {
    const updated = await db
      .update(vaultKeys)
      .set({ ...change, keyVersion: sql`${vaultKeys.keyVersion} + 1` })
      .where(and(eq(vaultKeys.userId, userId), eq(vaultKeys.keyVersion, expectedVersion)))
      .returning({ userId: vaultKeys.userId });
    return updated.length === 1;
  },

  async markVaultSetUp(db: Executor, userId: string, now: Date) {
    await db
      .update(users)
      .set({ vaultSetupAt: now, lastRecoveryCheckAt: now, updatedAt: now })
      .where(eq(users.id, userId));
  },

  async markRecoveryChecked(db: Executor, userId: string, now: Date) {
    await db
      .update(users)
      .set({ lastRecoveryCheckAt: now, updatedAt: now })
      .where(eq(users.id, userId));
  },
};
