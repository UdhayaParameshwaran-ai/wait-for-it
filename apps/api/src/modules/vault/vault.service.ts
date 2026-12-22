import { findReleasedTimeShare } from "../escrow/releases.repository";
import {
  ErrorCode,
  type CommitItemRequest,
  type DeleteItemRequest,
  type DeletionSchedule,
  type LockOptions,
  type VaultItem,
  type VaultItemDetail,
} from "@wfi/contracts";
import { quicknetRounds } from "@wfi/crypto";
import { AuditAction, recordAudit, type Db } from "@wfi/db";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  newId,
  type Clock,
  type ObjectStore,
} from "@wfi/server";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "../../app";
import type { Authenticated, RequestContext } from "../auth/auth.service";
import { deletionRepository as deletions } from "../deletion/deletion.repository";
import { checkLock } from "./lock-rules";
import { vaultRepository as repo } from "./vault.repository";

const DAY = 24 * 60 * 60 * 1000;
const DOWNLOAD_LINK_SECONDS = 5 * 60;
const MB = 1024 * 1024;

type Deps = {
  db: Db;
  clock: Clock;
  storage: ObjectStore;
  config: Pick<AppConfig, "vault" | "escrow" | "notes">;
  /** Throws unless the proof matches the vault password. Used before every sensitive action. */
  requireVaultPassword: (
    auth: Authenticated,
    proof: string,
    context: RequestContext,
  ) => Promise<unknown>;
};

type ItemRow = NonNullable<Awaited<ReturnType<typeof repo.findOwned>>>;

function toItem(row: ItemRow, executeAt: Date | null = null): VaultItem {
  return {
    id: row.id,
    status: row.status as VaultItem["status"],
    sizeBytes: row.sizeBytes,
    encryptedMeta: row.encryptedMeta!.toString("base64"),
    lockedAt: row.lockedAt!.toISOString(),
    unlockAt: row.unlockAt!.toISOString(),
    deletion: executeAt ? { executeAt: executeAt.toISOString() } : null,
  };
}

export function createVaultService({ db, clock, storage, config, requireVaultPassword }: Deps) {
  const limits = config.vault;

  function requireVault(auth: Authenticated) {
    if (!auth.user.vaultSetupAt)
      throw new ConflictError("Set up your vault first.", ErrorCode.VaultNotSetUp);
  }

  async function findLocked(auth: Authenticated, id: string) {
    const row = await repo.findOwned(db, auth.user.id, id);
    if (!row || row.status === "uploading") throw new NotFoundError("Item not found.");
    return row;
  }

  return {
    async lockOptions(auth: Authenticated): Promise<LockOptions> {
      const { maxFileBytes, quotaBytes, minLockDays, maxLockDays } = limits;
      return {
        limits: {
          maxFileBytes,
          quotaBytes,
          minLockDays,
          maxLockDays,
          usedBytes: await repo.usedBytes(db, auth.user.id),
        },
        escrow: config.escrow,
      };
    },

    /** Reserves space and returns a link for the browser to upload the encrypted file to. */
    async create(auth: Authenticated, sizeBytes: number) {
      requireVault(auth);
      if (sizeBytes > limits.maxFileBytes) {
        throw new ValidationError([
          {
            field: "sizeBytes",
            message: `Files can be up to ${Math.floor(limits.maxFileBytes / MB)} MB.`,
          },
        ]);
      }
      const now = clock.now();
      const id = newId();
      const storageKey = randomUUID(); // random, so the path says nothing about the user or the time
      const uploadExpiresAt = new Date(now.getTime() + limits.uploadLinkMinutes * 60_000);
      await db.transaction(async (tx) => {
        await repo.lockUser(tx, auth.user.id);
        if ((await repo.usedBytes(tx, auth.user.id)) + sizeBytes > limits.quotaBytes) {
          throw new ConflictError(
            `This would go over your ${Math.floor(limits.quotaBytes / MB)} MB of storage.`,
            ErrorCode.QuotaExceeded,
          );
        }
        await repo.insertUploading(tx, {
          id,
          userId: auth.user.id,
          status: "uploading",
          sizeBytes,
          storageKey,
          uploadExpiresAt,
          createdAt: now,
          updatedAt: now,
        });
      });
      const uploadUrl = await storage.uploadUrl(
        storageKey,
        sizeBytes,
        limits.uploadLinkMinutes * 60,
      );
      return { id, uploadUrl, uploadExpiresAt: uploadExpiresAt.toISOString() };
    },

    /** Records the lock once the file is uploaded. From here the item cannot change. */
    async commit(
      auth: Authenticated,
      id: string,
      input: CommitItemRequest,
      context: RequestContext,
    ) {
      const now = clock.now();
      const item = await repo.findOwned(db, auth.user.id, id);
      if (!item) throw new NotFoundError("Item not found.");
      if (item.status !== "uploading") throw new ConflictError("This item is already locked.");
      if (item.uploadExpiresAt! <= now)
        throw new ConflictError("The upload took too long. Please start again.");
      checkLock(input, now, limits, config.escrow.keyId);

      const stored = await storage.size(item.storageKey);
      if (stored !== item.sizeBytes) {
        if (stored !== null) await storage.remove(item.storageKey);
        throw new ConflictError("The file did not upload completely. Please try again.");
      }

      const lockId = newId();
      const round = input.lock.round;
      await db.transaction(async (tx) => {
        await repo.insertLock(tx, {
          id: lockId,
          formatVersion: 1,
          tlockTimeShare: input.lock.timeShareLocked,
          drandChain: "quicknet",
          drandRound: round,
          // When the round is released: the moment it really opens.
          unlockAt: quicknetRounds.timeOfRound(round),
          createdAt: now,
        });
        await repo.insertEscrowShare(tx, {
          lockId,
          ciphertext: Buffer.from(input.escrow.timeShare, "base64"),
          escrowKeyId: input.escrow.keyId,
          createdAt: now,
        });
        const locked = await repo.markLocked(tx, id, now, {
          lockId,
          encryptedMeta: Buffer.from(input.encryptedMeta, "base64"),
          wrappedUserShare: Buffer.from(input.userShareWrapped, "base64"),
          contentSha256: Buffer.from(input.contentSha256, "base64"),
        });
        if (!locked) throw new ConflictError("This item is already locked.");
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.ItemLocked,
          targetType: "vault_item",
          targetId: id,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    async list(auth: Authenticated) {
      const rows = await repo.listLocked(db, auth.user.id);
      const waiting = await deletions.pendingFor(
        db,
        "vault_item",
        rows.filter((r) => r.status === "deletion_pending").map((r) => r.id),
      );
      return { items: rows.map((r) => toItem(r, waiting.get(r.id) ?? null)) };
    },

    async detail(auth: Authenticated, id: string): Promise<VaultItemDetail> {
      const row = await findLocked(auth, id);
      const waiting = await deletions.pending(db, "vault_item", id);
      return {
        ...toItem(row, waiting?.executeAt ?? null),
        userShareWrapped: row.wrappedUserShare!.toString("base64"),
        timeShare: {
          scheme: `drand-${row.drandChain}`,
          round: row.drandRound!,
          locked: row.tlockTimeShare!,
          released: (await findReleasedTimeShare(db, row.lockId!)) !== null,
        },
      };
    },

    /**
     * Starts the 7-day wait. The item is closed straight away; the worker deletes it when the
     * wait ends, unless it is cancelled first. Asking again returns the same date.
     */
    async requestDeletion(
      auth: Authenticated,
      id: string,
      input: DeleteItemRequest,
      context: RequestContext,
    ): Promise<DeletionSchedule> {
      await findLocked(auth, id);
      await requireVaultPassword(auth, input.passwordProof, context);
      const now = clock.now();
      return db.transaction(async (tx) => {
        const existing = await deletions.pending(tx, "vault_item", id);
        if (existing) return { executeAt: existing.executeAt.toISOString() };
        const executeAt = new Date(now.getTime() + config.notes.deletionWaitDays * DAY);
        await repo.setStatus(tx, id, "locked", "deletion_pending", now);
        await deletions.insert(tx, {
          id: newId(),
          targetType: "vault_item",
          targetId: id,
          requestedBy: auth.user.id,
          requestedAt: now,
          executeAt,
        });
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.ItemDeletionRequested,
          targetType: "vault_item",
          targetId: id,
          outcome: "success",
          requestId: context.requestId,
        });
        return { executeAt: executeAt.toISOString() };
      });
    },

    /** Changes of mind are free, up to the moment the wait ends. */
    async cancelDeletion(auth: Authenticated, id: string, context: RequestContext) {
      await findLocked(auth, id);
      const now = clock.now();
      await db.transaction(async (tx) => {
        if (!(await deletions.cancel(tx, "vault_item", id, now))) {
          throw new ConflictError("There is no deletion waiting that can still be cancelled.");
        }
        await repo.setStatus(tx, id, "deletion_pending", "locked", now);
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.ItemDeletionCancelled,
          targetType: "vault_item",
          targetId: id,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    /** A short-lived link to the encrypted file. Downloading is allowed any time; it is still locked. */
    async contentLink(auth: Authenticated, id: string, context: RequestContext) {
      const row = await findLocked(auth, id);
      if (row.status === "deletion_pending") {
        throw new ConflictError("This item is waiting to be deleted, so it is closed.");
      }
      const now = clock.now();
      await recordAudit(db, {
        occurredAt: now,
        actorType: "user",
        actorId: auth.user.id,
        action: AuditAction.ItemDownloaded,
        targetType: "vault_item",
        targetId: id,
        outcome: "success",
        requestId: context.requestId,
        details: { beforeUnlock: now < row.unlockAt! },
      });
      return { url: await storage.downloadUrl(row.storageKey, DOWNLOAD_LINK_SECONDS) };
    },
  };
}

export type VaultService = ReturnType<typeof createVaultService>;
