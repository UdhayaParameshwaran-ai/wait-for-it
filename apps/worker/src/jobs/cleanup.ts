import { sessions, signInTokens } from "@wfi/db";
import { lt, or } from "drizzle-orm";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;

/** Deletes what has run out: sign-in links, and sessions past their end or unused too long. */
export const cleanup: JobDefinition = {
  name: "cleanup",
  cron: "0 * * * *",
  async run(_jobs, { db, clock, logger, config }) {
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
    logger.info({ signInLinks: links.length, sessions: ended.length }, "cleanup done");
  },
};
