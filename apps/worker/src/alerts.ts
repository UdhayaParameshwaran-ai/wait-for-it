import { opsAlerts } from "@wfi/db";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { JobContext } from "./jobs/types";

const PREFIX = "[Wait For It]";

function recipients(ctx: JobContext, extra: string[]) {
  return [...new Set([...(ctx.config.opsEmail ? [ctx.config.opsEmail] : []), ...extra])];
}

async function notify(ctx: JobContext, to: string[], subject: string, text: string) {
  for (const address of to) {
    try {
      await ctx.mailer.send({ to: address, subject, text });
    } catch (error) {
      ctx.logger.error({ err: error }, "alert email failed");
    }
  }
}

/**
 * Records a problem and tells people, once. Seeing the same problem again changes nothing;
 * after it was resolved, it counts as new. Details are plain words, never personal data.
 * Returns true when this call raised it.
 */
export async function raiseAlert(
  ctx: JobContext,
  key: string,
  subject: string,
  detail: string,
  alsoTell: string[] = [],
): Promise<boolean> {
  const now = ctx.clock.now();
  // Inserts a new problem, or re-opens one that was resolved. An open one is left as it is.
  const raised = await ctx.db
    .insert(opsAlerts)
    .values({ key, raisedAt: now, detail })
    .onConflictDoUpdate({
      target: opsAlerts.key,
      set: { raisedAt: now, resolvedAt: null, detail },
      setWhere: isNotNull(opsAlerts.resolvedAt),
    })
    .returning({ key: opsAlerts.key });
  if (raised.length === 0) return false;
  ctx.logger.error({ alert: key, detail }, "alert raised");
  await notify(ctx, recipients(ctx, alsoTell), `${PREFIX} ${subject}`, `${subject}\n\n${detail}`);
  return true;
}

/** Says a problem is over, if it was open. Returns true when this call closed it. */
export async function resolveAlert(
  ctx: JobContext,
  key: string,
  subject: string,
): Promise<boolean> {
  const now = ctx.clock.now();
  const closed = await ctx.db
    .update(opsAlerts)
    .set({ resolvedAt: now })
    .where(and(eq(opsAlerts.key, key), isNull(opsAlerts.resolvedAt)))
    .returning({ key: opsAlerts.key });
  if (closed.length === 0) return false;
  ctx.logger.info({ alert: key }, "alert resolved");
  await notify(
    ctx,
    recipients(ctx, []),
    `${PREFIX} Resolved: ${subject}`,
    `This is over: ${subject}.`,
  );
  return true;
}
