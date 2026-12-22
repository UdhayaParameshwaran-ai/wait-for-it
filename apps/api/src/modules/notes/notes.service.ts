import { findReleasedTimeShare } from "../escrow/releases.repository";
import type { CreateNoteRequest, NoteManage, NoteOptions, NoteView } from "@wfi/contracts";
import { quicknetRounds } from "@wfi/crypto";
import { AuditAction, recordAudit, type Db } from "@wfi/db";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  noteExpiresAt,
  newId,
  ValidationError,
  type Clock,
} from "@wfi/server";
import { createHash, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "../../app";
import type { RequestContext } from "../auth/auth.service";
import { checkLock } from "../vault/lock-rules";
import { deletionRepository as deletions } from "../deletion/deletion.repository";
import { notesRepository as repo } from "./notes.repository";

const DAY = 24 * 60 * 60 * 1000;

type Deps = { db: Db; clock: Clock; config: Pick<AppConfig, "vault" | "escrow" | "notes"> };

export function createNotesService({ db, clock, config }: Deps) {
  const rules = { openedDays: config.notes.openedDays, unopenedDays: config.notes.unopenedDays };

  /** A note that has run its course is gone, even before the worker has removed it. */
  async function findLive(id: string, now: Date) {
    const note = await repo.find(db, id);
    if (!note || now >= noteExpiresAt(note, rules)) throw new NotFoundError("This note is gone.");
    return note;
  }

  /** The delete link's token proves the sender. Unknown notes and wrong tokens look the same. */
  async function findForSender(id: string, token: string, now: Date) {
    const note = await repo.find(db, id);
    const given = createHash("sha256").update(Buffer.from(token, "base64url")).digest();
    const valid =
      note !== null &&
      note.deleteTokenHash.length === given.length &&
      timingSafeEqual(note.deleteTokenHash, given);
    if (!note || !valid) throw new ForbiddenError("This delete link is not valid.");
    if (now >= noteExpiresAt(note, rules)) throw new NotFoundError("This note is gone.");
    return note;
  }

  const iso = (d: Date) => d.toISOString();

  return {
    options(): NoteOptions {
      return {
        limits: { minLockDays: config.vault.minLockDays, maxLockDays: config.vault.maxLockDays },
        escrow: config.escrow,
      };
    },

    async create(input: CreateNoteRequest, context: RequestContext) {
      const now = clock.now();
      const size = Buffer.from(input.ciphertext, "base64").length;
      if (size > config.notes.maxBytes) {
        throw new ValidationError([{ field: "ciphertext", message: "This note is too long." }]);
      }
      checkLock(input, now, config.vault, config.escrow.keyId);

      await db.transaction(async (tx) => {
        const lockId = newId();
        await repo.insertLock(tx, {
          id: lockId,
          formatVersion: 1,
          tlockTimeShare: input.lock.timeShareLocked,
          drandChain: "quicknet",
          drandRound: input.lock.round,
          unlockAt: quicknetRounds.timeOfRound(input.lock.round),
          createdAt: now,
        });
        await repo.insertEscrowShare(tx, {
          lockId,
          ciphertext: Buffer.from(input.escrow.timeShare, "base64"),
          escrowKeyId: input.escrow.keyId,
          createdAt: now,
        });
        const inserted = await repo.insert(tx, {
          id: input.id,
          status: "active",
          lockId,
          ciphertext: Buffer.from(input.ciphertext, "base64"),
          deleteTokenHash: Buffer.from(input.deleteTokenHash, "base64"),
          createdAt: now,
        });
        if (!inserted) throw new ConflictError("A note with this id already exists.");
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "anonymous",
          action: AuditAction.NoteCreated,
          targetType: "note",
          targetId: input.id,
          outcome: "success",
          requestId: context.requestId,
        });
      });
      return { id: input.id };
    },

    /** Countdown before the reveal; the note on and after it; nothing while it waits to be deleted. */
    async view(id: string): Promise<NoteView> {
      const now = clock.now();
      const note = await findLive(id, now);
      if (note.status === "deletion_pending") return { state: "closed" };
      if (now < note.unlockAt) return { state: "locked", unlockAt: iso(note.unlockAt) };

      const openedAt = note.openedAt ?? (await repo.markOpened(db, id, now));
      return {
        state: "open",
        unlockAt: iso(note.unlockAt),
        ciphertext: note.ciphertext.toString("base64"),
        timeShare: {
          scheme: "drand-quicknet",
          round: note.drandRound,
          locked: note.tlockTimeShare,
        },
        releasedTimeShare: await findReleasedTimeShare(db, note.lockId),
        openedAt: iso(openedAt),
        expiresAt: iso(noteExpiresAt({ openedAt, unlockAt: note.unlockAt }, rules)),
      };
    },

    async manage(id: string, token: string): Promise<NoteManage> {
      const note = await findForSender(id, token, clock.now());
      const deletion = await deletions.pending(db, "note", id);
      return {
        unlockAt: iso(note.unlockAt),
        openedAt: note.openedAt ? iso(note.openedAt) : null,
        expiresAt: note.openedAt ? iso(noteExpiresAt(note, rules)) : null,
        deletion: deletion ? { executeAt: iso(deletion.executeAt) } : null,
      };
    },

    /** Starts the wait. Asking again returns the same date, so a double click changes nothing. */
    async requestDeletion(id: string, token: string, context: RequestContext) {
      const now = clock.now();
      await findForSender(id, token, now);
      return db.transaction(async (tx) => {
        const existing = await deletions.pending(tx, "note", id);
        if (existing) return { executeAt: iso(existing.executeAt) };
        const executeAt = new Date(now.getTime() + config.notes.deletionWaitDays * DAY);
        await repo.setStatus(tx, id, "active", "deletion_pending");
        await deletions.insert(tx, {
          id: newId(),
          targetType: "note",
          targetId: id,
          requestedAt: now,
          executeAt,
        });
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "anonymous",
          action: AuditAction.NoteDeletionRequested,
          targetType: "note",
          targetId: id,
          outcome: "success",
          requestId: context.requestId,
        });
        return { executeAt: iso(executeAt) };
      });
    },

    async cancelDeletion(id: string, token: string, context: RequestContext) {
      const now = clock.now();
      await findForSender(id, token, now);
      await db.transaction(async (tx) => {
        if (!(await deletions.cancel(tx, "note", id, now)))
          throw new ConflictError("No deletion is waiting.");
        await repo.setStatus(tx, id, "deletion_pending", "active");
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "anonymous",
          action: AuditAction.NoteDeletionCancelled,
          targetType: "note",
          targetId: id,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },
  };
}

export type NotesService = ReturnType<typeof createNotesService>;
