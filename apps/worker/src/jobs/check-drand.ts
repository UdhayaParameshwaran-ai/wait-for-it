import { opsChecks } from "@wfi/db";
import { quicknetRounds } from "@wfi/crypto";
import { newId } from "@wfi/server";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { raiseAlert, resolveAlert } from "../alerts";
import { DRAND_DOWN } from "../drand-outage";
import type { JobDefinition } from "./types";

const MIN = 60 * 1000;
const KEEP = 7 * 24 * 60 * MIN;

/**
 * Every minute, asks drand for its newest round and compares it with the clock. Locks open
 * from drand, so if it is unreachable or far behind for 15 minutes (a setting) we alert, and
 * say when it is back. One failed check alone is not an alert; relays blink.
 */
export const checkDrand: JobDefinition = {
  name: "check-drand",
  cron: "* * * * *",
  async run(_jobs, ctx) {
    const { db, clock, drand, config, logger } = ctx;
    if (!drand) return;
    const now = clock.now();

    let ok = false;
    let detail: string;
    try {
      const latest = await drand.latestRound();
      const lag = quicknetRounds.roundAt(now) - latest;
      ok = lag <= config.drandMaxLagRounds;
      detail = ok ? `round ${latest}` : `round ${latest} is ${lag} rounds behind the clock`;
    } catch (error) {
      detail = error instanceof Error ? error.message : "unreachable";
    }
    await db.insert(opsChecks).values({ id: newId(), name: "drand", ok, detail, checkedAt: now });
    await db.delete(opsChecks).where(lt(opsChecks.checkedAt, new Date(now.getTime() - KEEP)));

    if (ok) {
      await resolveAlert(ctx, DRAND_DOWN, "drand is reachable again");
      return;
    }
    logger.warn({ detail }, "drand check failed");

    // Down means: nothing healthy for the whole window, and we have been watching at least that long.
    const windowStart = new Date(now.getTime() - config.drandDownMinutes * MIN);
    const [recent] = await db
      .select({ healthy: sql<number>`count(*) filter (where ${opsChecks.ok})`.mapWith(Number) })
      .from(opsChecks)
      .where(and(eq(opsChecks.name, "drand"), gte(opsChecks.checkedAt, windowStart)));
    const [first] = await db
      .select({
        oldest: sql<Date | null>`min(${opsChecks.checkedAt})`.mapWith((v) =>
          v ? new Date(v) : null,
        ),
      })
      .from(opsChecks)
      .where(eq(opsChecks.name, "drand"));
    if (recent?.healthy === 0 && first?.oldest && first.oldest <= windowStart) {
      await raiseAlert(
        ctx,
        DRAND_DOWN,
        "drand has been unreachable",
        `No healthy drand check for ${config.drandDownMinutes} minutes (${detail}). Items that reach their date cannot open until it is back.`,
      );
    }
  },
};
