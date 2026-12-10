import { sessions, signInTokens, vaultItems } from "@wfi/db";
import { and, eq, lt, or } from "drizzle-orm";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Deletes what has run out: sign-in links, sessions past their end or unused too long,
 * and vault uploads that were never finished.
 */
export const cleanup: JobDefinition = {
  name: "cleanup",
  cron: "0 * * * *",
  async run(_jobs, { db, clock, logger, config, storage }) {
    const now = clock.now();
    const idleSince = new Date(now.getTime() - config.sessionIdleDays * DAY);
    const links = await db
      .delete(signInTokens)
      .where(lt(signInTokens.expiresAt, now))
      .returning({ x: signInTokens.expiresAt });
    const ended = await db
      .delete(sessions)
      .where(or(lt(sessions.expiresAt, now), lt(sessions.lastSeenAt, idleSince)))
      .returning({ x: sessions.id });
    const unfinished = await db
      .select({ id: vaultItems.id, storageKey: vaultItems.storageKey })
      .from(vaultItems)
      .where(and(eq(vaultItems.status, "uploading"), lt(vaultItems.uploadExpiresAt, now)));
    for (const item of unfinished) {
      // File first: if this stops halfway, the row is still there and the next run retries.
      await storage.remove(item.storageKey);
      await db
        .delete(vaultItems)
        .where(and(eq(vaultItems.id, item.id), eq(vaultItems.status, "uploading")));
    }
    logger.info(
      { signInLinks: links.length, sessions: ended.length, unfinishedUploads: unfinished.length },
      "cleanup done",
    );
  },
};
