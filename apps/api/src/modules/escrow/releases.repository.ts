import { escrowReleases, type Executor } from "@wfi/db";
import { eq } from "drizzle-orm";

/** The time share T, once the worker has released it (an approved emergency, or drand down). */
export async function findReleasedTimeShare(db: Executor, lockId: string): Promise<string | null> {
  const [row] = await db
    .select({ timeShare: escrowReleases.timeShare })
    .from(escrowReleases)
    .where(eq(escrowReleases.lockId, lockId));
  return row ? Buffer.from(row.timeShare).toString("base64") : null;
}
