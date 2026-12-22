import {
  AuditAction,
  escrowReleases,
  escrowShares,
  locks,
  noteRows,
  opsChecks,
  recordAudit,
  vaultItems,
} from "@wfi/db";
import { newId } from "@wfi/server";
import { and, desc, eq, gte, isNotNull, isNull, lte, or } from "drizzle-orm";
import { drandDownSince } from "../drand-outage";
import type { JobDefinition } from "./types";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
/** A check older than this says nothing about drand now: the checks themselves have stopped. */
const FRESH = 10 * MIN;

/**
 * If drand stays down, items that reached their date would never open. After a long outage (a
 * setting, 24 hours) this hands out the time share T from our spare copy, for items and notes
 * whose date passed at least as long ago. Never before the date. U is never here, so the owner's
 * vault password, or the note's link, is still needed. A copy that cannot be decrypted makes the
 * job fail at the end, which raises an alert; the others are released all the same.
 */
export const releaseOutage: JobDefinition = {
  name: "release-outage",
  cron: "* * * * *",
  async run(_jobs, { db, clock, logger, escrowKeys, config }) {
    const now = clock.now();
    const cutoff = new Date(now.getTime() - config.drandReleaseHours * HOUR);
    const downSince = await drandDownSince(db);
    if (!downSince || downSince > cutoff) return;
    const [latest] = await db
      .select({ ok: opsChecks.ok, checkedAt: opsChecks.checkedAt })
      .from(opsChecks)
      .where(eq(opsChecks.name, "drand"))
      .orderBy(desc(opsChecks.checkedAt))
      .limit(1);
    if (!latest || latest.ok || latest.checkedAt < new Date(now.getTime() - FRESH)) return;

    const due = await db
      .select({
        lockId: locks.id,
        itemId: vaultItems.id,
        noteId: noteRows.id,
        ciphertext: escrowShares.ciphertext,
        keyId: escrowShares.escrowKeyId,
      })
      .from(locks)
      .innerJoin(escrowShares, eq(escrowShares.lockId, locks.id))
      .leftJoin(escrowReleases, eq(escrowReleases.lockId, locks.id))
      .leftJoin(vaultItems, and(eq(vaultItems.lockId, locks.id), eq(vaultItems.status, "locked")))
      .leftJoin(noteRows, and(eq(noteRows.lockId, locks.id), eq(noteRows.status, "active")))
      .where(
        and(
          lte(locks.unlockAt, cutoff),
          isNull(escrowReleases.id),
          or(isNotNull(vaultItems.id), isNotNull(noteRows.id)),
        ),
      )
      .orderBy(desc(locks.unlockAt))
      .limit(1000);
    if (due.length === 0) return;
    if (!escrowKeys) throw new Error(`${due.length} locks are waiting, but no escrow key is set`);

    // The alert came a little after the outage began.
    const outageStart = new Date(downSince.getTime() - config.drandDownMinutes * MIN);
    let failed = 0;
    for (const lock of due) {
      const targetId = (lock.itemId ?? lock.noteId)!;
      try {
        const timeShare = await escrowKeys.decryptTimeShare(lock.keyId, lock.ciphertext, targetId);
        await db.transaction(async (tx) => {
          const added = await tx
            .insert(escrowReleases)
            .values({
              id: newId(),
              lockId: lock.lockId,
              reason: "drand_unavailable",
              timeShare: Buffer.from(timeShare),
              releasedAt: now,
            })
            .onConflictDoNothing()
            .returning({ id: escrowReleases.id });
          if (added.length === 0) return;
          // Someone who tried during the outage started the note's one day without seeing it.
          if (lock.noteId)
            await tx
              .update(noteRows)
              .set({ openedAt: null })
              .where(and(eq(noteRows.id, lock.noteId), gte(noteRows.openedAt, outageStart)));
          await recordAudit(tx, {
            occurredAt: now,
            actorType: "system",
            action: AuditAction.OutageReleased,
            targetType: lock.itemId ? "vault_item" : "note",
            targetId,
            outcome: "success",
          });
        });
      } catch (error) {
        failed++;
        logger.error({ err: error, targetId }, "outage release failed, will retry");
      }
    }
    logger.warn({ released: due.length - failed, failed }, "time shares released: drand is down");
    if (failed > 0) throw new Error(`${failed} of ${due.length} outage releases failed`);
  },
};
