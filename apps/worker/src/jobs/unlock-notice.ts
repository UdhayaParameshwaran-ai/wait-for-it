import { locks, users, vaultItems } from "@wfi/db";
import { and, eq, isNull, lte } from "drizzle-orm";
import { raiseAlert, resolveAlert } from "../alerts";
import type { JobDefinition } from "./types";

export const UNLOCK_SUBJECT = "Something you locked is ready to open";

/** Failing for this long is no longer a hiccup. */
const ALERT_AFTER = 30 * 60 * 1000;
const ALERT_KEY = "unlock_email_failing";

function unlockEmail(to: string, appOrigin: string) {
  return {
    to,
    subject: UNLOCK_SUBJECT,
    text: [
      "An item you locked in Wait For It can be opened now.",
      "",
      `Sign in and open your vault: ${appOrigin}/vault`,
      "",
      "You will need your vault password. If you have forgotten it, your recovery code works too.",
    ].join("\n"),
  };
}

/**
 * Tells people their item has unlocked, once. The item is claimed first, so two runs cannot
 * both send it; if sending fails the claim is released and the next minute tries again. An
 * email still failing half an hour after the date raises an alert.
 */
export const unlockNotice: JobDefinition = {
  name: "unlock-notice",
  cron: "* * * * *",
  async run(_jobs, ctx) {
    const { db, clock, logger, mailer, config } = ctx;
    const now = clock.now();
    const due = await db
      .select({ id: vaultItems.id, email: users.email, unlockAt: locks.unlockAt })
      .from(vaultItems)
      .innerJoin(locks, eq(locks.id, vaultItems.lockId))
      .innerJoin(users, eq(users.id, vaultItems.userId))
      .where(
        and(
          eq(vaultItems.status, "locked"),
          isNull(vaultItems.unlockNotifiedAt),
          lte(locks.unlockAt, now),
        ),
      )
      .limit(100);

    let sent = 0;
    let failed = 0;
    let late = 0;
    for (const item of due) {
      const claimed = await db
        .update(vaultItems)
        .set({ unlockNotifiedAt: now })
        .where(and(eq(vaultItems.id, item.id), isNull(vaultItems.unlockNotifiedAt)))
        .returning({ id: vaultItems.id });
      if (claimed.length === 0) continue; // another run got it
      try {
        await mailer.send(unlockEmail(item.email, config.appOrigin));
        sent++;
      } catch (error) {
        failed++;
        if (now.getTime() - item.unlockAt.getTime() >= ALERT_AFTER) late++;
        logger.warn({ err: error, itemId: item.id }, "unlock notice not sent; will retry");
        await db
          .update(vaultItems)
          .set({ unlockNotifiedAt: null })
          .where(eq(vaultItems.id, item.id));
      }
    }
    if (due.length > 0) logger.info({ due: due.length, sent }, "unlock notices");
    if (late > 0) {
      await raiseAlert(
        ctx,
        ALERT_KEY,
        "Emails about opened items are failing",
        `${late} could not be sent for at least 30 minutes. They are retried every minute. Check SMTP_URL and the email provider.`,
      );
    } else if (failed === 0) {
      await resolveAlert(ctx, ALERT_KEY, "emails about opened items are going out again");
    }
  },
};
