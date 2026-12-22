import type {
  ChangeVaultPasswordRequest,
  ResetVaultPasswordRequest,
  VaultKeys,
  VaultSetupRequest,
} from "@wfi/contracts";
import { AuditAction, recordAudit, type Db } from "@wfi/db";
import { ConflictError, ForbiddenError, NotFoundError, type Clock } from "@wfi/server";
import type { Authenticated, RequestContext } from "../auth/auth.service";
import { hashProof, proofMatches } from "./password-proof";
import { guessLimit } from "./guess-limit";
import { accountsRepository as repo } from "./accounts.repository";

const bytes = (base64: string) => Buffer.from(base64, "base64");

export function createAccountsService({ db, clock }: { db: Db; clock: Clock }) {
  const guesses = guessLimit(clock);

  /**
   * The check for every sensitive action: changing the password, deleting an item and
   * emergency requests. A wrong proof is recorded and refused.
   */
  async function requireVaultPassword(auth: Authenticated, proof: string, context: RequestContext) {
    const keys = await repo.find(db, auth.user.id);
    if (!keys) throw new NotFoundError("Set up your vault first.");
    guesses.take(auth.user.id);
    if (await proofMatches(keys.passwordProofHash, proof)) {
      guesses.clear(auth.user.id);
      return keys;
    }
    await recordAudit(db, {
      occurredAt: clock.now(),
      actorType: "user",
      actorId: auth.user.id,
      action: AuditAction.VaultPasswordRejected,
      outcome: "denied",
      requestId: context.requestId,
    });
    throw new ForbiddenError("The vault password is not correct.");
  }

  /** The same check for "I have my recovery code": a wrong proof is recorded and refused. */
  async function requireRecoveryProof(auth: Authenticated, proof: string, context: RequestContext) {
    const keys = await repo.find(db, auth.user.id);
    if (!keys) throw new NotFoundError("Set up your vault first.");
    guesses.take(auth.user.id);
    if (keys.recoveryProofHash && (await proofMatches(keys.recoveryProofHash, proof))) {
      guesses.clear(auth.user.id);
      return keys;
    }
    await recordAudit(db, {
      occurredAt: clock.now(),
      actorType: "user",
      actorId: auth.user.id,
      action: AuditAction.RecoveryRejected,
      outcome: "denied",
      requestId: context.requestId,
    });
    throw new ForbiddenError("That recovery code is not correct.");
  }

  return {
    requireVaultPassword,

    async setUp(auth: Authenticated, input: VaultSetupRequest, context: RequestContext) {
      const now = clock.now();
      const passwordProofHash = await hashProof(input.passwordProof);
      const recoveryProofHash = await hashProof(input.recoveryProof);
      await db.transaction(async (tx) => {
        const created = await repo.insert(tx, {
          userId: auth.user.id,
          kdfAlgorithm: input.kdfAlgorithm,
          kdfParams: input.kdfParams,
          kdfSalt: bytes(input.kdfSalt),
          masterKeyByPassword: bytes(input.masterKeyByPassword),
          masterKeyByRecovery: bytes(input.masterKeyByRecovery),
          passwordProofHash,
          recoveryProofHash,
          keyVersion: 1,
          updatedAt: now,
        });
        if (!created) throw new ConflictError("Your vault is already set up.");
        await repo.markVaultSetUp(tx, auth.user.id, now);
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.VaultSetUp,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    async getKeys(auth: Authenticated): Promise<VaultKeys> {
      const keys = await repo.find(db, auth.user.id);
      if (!keys) throw new NotFoundError("No vault yet.");
      return {
        kdfAlgorithm: keys.kdfAlgorithm,
        kdfParams: keys.kdfParams,
        kdfSalt: keys.kdfSalt.toString("base64"),
        masterKeyByPassword: keys.masterKeyByPassword.toString("base64"),
        masterKeyByRecovery: keys.masterKeyByRecovery.toString("base64"),
        keyVersion: keys.keyVersion,
      };
    },

    async changePassword(
      auth: Authenticated,
      input: ChangeVaultPasswordRequest,
      context: RequestContext,
    ) {
      await requireVaultPassword(auth, input.currentProof, context);
      const now = clock.now();
      const passwordProofHash = await hashProof(input.newPasswordProof);
      await db.transaction(async (tx) => {
        const changed = await repo.replacePasswordKey(tx, auth.user.id, input.keyVersion, {
          kdfParams: input.kdfParams,
          kdfSalt: bytes(input.kdfSalt),
          masterKeyByPassword: bytes(input.masterKeyByPassword),
          passwordProofHash,
          updatedAt: now,
        });
        if (!changed)
          throw new ConflictError(
            "Your vault keys changed on another device. Reload and try again.",
          );
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.VaultPasswordChanged,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    /** Forgot the vault password: the recovery code proves who is asking, and the new password is set. */
    async resetPassword(
      auth: Authenticated,
      input: ResetVaultPasswordRequest,
      context: RequestContext,
    ) {
      await requireRecoveryProof(auth, input.recoveryProof, context);
      const now = clock.now();
      const passwordProofHash = await hashProof(input.newPasswordProof);
      await db.transaction(async (tx) => {
        const changed = await repo.replacePasswordKey(tx, auth.user.id, input.keyVersion, {
          kdfParams: input.kdfParams,
          kdfSalt: bytes(input.kdfSalt),
          masterKeyByPassword: bytes(input.masterKeyByPassword),
          passwordProofHash,
          updatedAt: now,
        });
        if (!changed)
          throw new ConflictError(
            "Your vault keys changed on another device. Reload and try again.",
          );
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.PasswordReset,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    async recordRecoveryCheck(auth: Authenticated, proof: string, context: RequestContext) {
      await requireRecoveryProof(auth, proof, context);
      const now = clock.now();
      await db.transaction(async (tx) => {
        await repo.markRecoveryChecked(tx, auth.user.id, now);
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.RecoveryChecked,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },
  };
}

export type AccountsService = ReturnType<typeof createAccountsService>;
