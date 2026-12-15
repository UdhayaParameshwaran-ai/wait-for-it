import { emergencyRequests } from "@wfi/db";
import { and, inArray, like, lte, isNull } from "drizzle-orm";
import { opsAlerts } from "@wfi/db";
import { raiseAlert, resolveAlert } from "../alerts";
import type { JobDefinition } from "./types";

const HOUR = 60 * 60 * 1000;
const PREFIX = "emergency_overdue:";

/**
 * We promise an answer within a day. When a request has waited 12 hours (a setting) the
 * reviewers and ops are told, leaving half the time to act. The message never carries the
 * reason, only that something is waiting.
 */
export const checkOverdueEmergency: JobDefinition = {
  name: "check-overdue-emergency",
  cron: "*/10 * * * *",
  async run(_jobs, ctx) {
    const { db, clock, config } = ctx;
    const waitingSince = new Date(clock.now().getTime() - config.emergencyAlertHours * HOUR);
    const waiting = await db
      .select({ id: emergencyRequests.id })
      .from(emergencyRequests)
      .where(
        and(
          inArray(emergencyRequests.status, ["submitted", "in_review"]),
          lte(emergencyRequests.createdAt, waitingSince),
        ),
      );
    const waitingIds = new Set(waiting.map((r) => r.id));

    for (const { id } of waiting) {
      await raiseAlert(
        ctx,
        `${PREFIX}${id}`,
        "An emergency request is waiting for an answer",
        `A request has waited more than ${config.emergencyAlertHours} hours. Please answer it: ${config.appOrigin}/review`,
        config.reviewerEmails,
      );
    }

    // Close alerts for requests that have since been answered or withdrawn.
    const open = await db
      .select({ key: opsAlerts.key })
      .from(opsAlerts)
      .where(and(like(opsAlerts.key, `${PREFIX}%`), isNull(opsAlerts.resolvedAt)));
    for (const { key } of open) {
      if (!waitingIds.has(key.slice(PREFIX.length))) {
        await resolveAlert(ctx, key, "an emergency request was answered");
      }
    }
  },
};
