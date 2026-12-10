import { authIdentities, sessions, signInTokens, users, type Executor } from "@wfi/db";
import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";

export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;

export const authRepository = {
  async insertSignInToken(db: Executor, row: typeof signInTokens.$inferInsert) {
    await db.insert(signInTokens).values(row);
  },

  async countLinksSince(db: Executor, email: string, since: Date) {
    const [row] = await db
      .select({ n: count() })
      .from(signInTokens)
      .where(and(eq(signInTokens.email, email), gt(signInTokens.createdAt, since)));
    return row?.n ?? 0;
  },

  /** Marks a link used and returns its email, only if it is unused and unexpired. Atomic. */
  async consumeSignInToken(db: Executor, tokenHash: Buffer, now: Date) {
    const [row] = await db
      .update(signInTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(signInTokens.tokenHash, tokenHash),
          isNull(signInTokens.usedAt),
          gt(signInTokens.expiresAt, now),
        ),
      )
      .returning({ email: signInTokens.email });
    return row?.email ?? null;
  },

  /** Finds the account for a verified email, creating it if needed. Safe when two sign-ins race. */
  async upsertVerifiedUser(db: Executor, user: { id: string; email: string; now: Date }) {
    const [row] = await db
      .insert(users)
      .values({
        id: user.id,
        email: user.email,
        emailVerifiedAt: user.now,
        createdAt: user.now,
        updatedAt: user.now,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: {
          emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, excluded.email_verified_at)`,
        },
      })
      .returning();
    return row!;
  },

  async findUserById(db: Executor, id: string) {
    const [row] = await db.select().from(users).where(eq(users.id, id));
    return row ?? null;
  },

  async findUserByEmail(db: Executor, email: string) {
    const [row] = await db.select().from(users).where(eq(users.email, email));
    return row ?? null;
  },

  async findUserByIdentity(db: Executor, provider: "google", subject: string) {
    const [row] = await db
      .select({ user: users })
      .from(authIdentities)
      .innerJoin(users, eq(users.id, authIdentities.userId))
      .where(
        and(eq(authIdentities.provider, provider), eq(authIdentities.providerSubject, subject)),
      );
    return row?.user ?? null;
  },

  async addIdentity(db: Executor, row: typeof authIdentities.$inferInsert) {
    await db.insert(authIdentities).values(row).onConflictDoNothing();
  },

  async insertSession(db: Executor, row: typeof sessions.$inferInsert) {
    await db.insert(sessions).values(row);
  },

  async findSessionWithUser(db: Executor, tokenHash: Buffer) {
    const [row] = await db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, tokenHash));
    return row ?? null;
  },

  async touchSession(db: Executor, id: string, now: Date) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, id));
  },

  async deleteSession(db: Executor, id: string) {
    await db.delete(sessions).where(eq(sessions.id, id));
  },

  async deleteSessionsOfUser(db: Executor, userId: string) {
    await db.delete(sessions).where(eq(sessions.userId, userId));
  },

  async listSessions(db: Executor, userId: string, now: Date) {
    return db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
      .orderBy(desc(sessions.lastSeenAt));
  },
};
