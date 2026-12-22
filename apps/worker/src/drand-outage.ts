import { opsAlerts, type Executor } from "@wfi/db";
import { and, eq, isNull } from "drizzle-orm";

/** The alert check-drand keeps open for as long as drand is down. */
export const DRAND_DOWN = "drand_down";

/** When the open drand alert was raised, or null when drand is fine. */
export async function drandDownSince(db: Executor): Promise<Date | null> {
  const [alert] = await db
    .select({ raisedAt: opsAlerts.raisedAt })
    .from(opsAlerts)
    .where(and(eq(opsAlerts.key, DRAND_DOWN), isNull(opsAlerts.resolvedAt)));
  return alert?.raisedAt ?? null;
}
