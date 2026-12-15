import {
  AuditAction,
  emergencyRequests,
  escrowReleases,
  escrowShares,
  recordAudit,
  users,
  vaultItems,
} from "@wfi/db";
import { newId } from "@wfi/server";
import { and, eq, lte } from "drizzle-orm";
import type { JobDefinition } from "./types";

/**
 * After an approval and its waiting time, hands the owner the time share T so the item can
 * be opened early. The spare copy is decrypted through the escrow key; T goes to
 * escrow.releases, the request becomes "released", and the owner is told. U is never here, so
 * we still cannot open anything ourselves. A failure leaves the request approved for the next run.
 */
export const releaseEmergency: JobDefinition = {
  name: "release-emergency",
  cron: "* * * * *",
  async run(_jobs, { db, clock, logger, mailer, escrowKeys, config }) {
    const now = clock.now();
    const due = await db
      .select({
        requestId: emergencyRequests.id,
        itemId: vaultItems.id,
        lockId: vaultItems.lockId,
        ownerId: vaultItems.userId,
        ownerEmail: users.email,
        ciphertext: escrowShares.ciphertext,
        keyId: escrowShares.escrowKeyId,
      })
      .from(emergencyRequests)
      .innerJoin(vaultItems, eq(vaultItems.id, emergencyRequests.itemId))
      .innerJoin(users, eq(users.id, vaultItems.userId))
      .innerJoin(escrowShares, eq(escrowShares.lockId, vaultItems.lockId))
      .where(
        and(
          eq(emergencyRequests.status, "approved"),
          lte(emergencyRequests.releaseAt, now),
          eq(vaultItems.status, "locked"),
        ),
      )
      .limit(50);
    if (due.length === 0) return;
    if (!escrowKeys) {
      logger.warn(
        { waiting: due.length },
        "approved requests are waiting, but no escrow key is configured",
      );
      return;
    }

    for (const request of due) {
      try {
        const timeShare = await escrowKeys.decryptTimeShare(
          request.keyId,
          request.ciphertext,
          request.itemId,
        );
        const released = await db.transaction(async (tx) => {
          const moved = await tx
            .update(emergencyRequests)
            .set({ status: "released", updatedAt: now })
            .where(
              and(
                eq(emergencyRequests.id, request.requestId),
                eq(emergencyRequests.status, "approved"),
              ),
            )
            .returning({ id: emergencyRequests.id });
          if (moved.length === 0) return false; // cancelled in the meantime
          await tx
            .insert(escrowReleases)
            .values({
              id: newId(),
              lockId: request.lockId!,
              reason: "emergency",
              emergencyRequestId: request.requestId,
              timeShare: Buffer.from(timeShare),
              releasedAt: now,
            })
            .onConflictDoNothing();
          await recordAudit(tx, {
            occurredAt: now,
            actorType: "system",
            action: AuditAction.EmergencyReleased,
            targetType: "emergency_request",
            targetId: request.requestId,
            outcome: "success",
          });
          return true;
        });
        if (!released) continue;
        try {
          await mailer.send({
            to: request.ownerEmail,
            subject: "Your item can be opened now",
            text: `The emergency request you made was approved, and the item can now be opened:\n${config.appOrigin}/vault`,
          });
        } catch (error) {
          logger.error({ err: error, requestId: request.requestId }, "release email failed");
        }
      } catch (error) {
        logger.error({ err: error, requestId: request.requestId }, "release failed, will retry");
      }
    }
  },
};
