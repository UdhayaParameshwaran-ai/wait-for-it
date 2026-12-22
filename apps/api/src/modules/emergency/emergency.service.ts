import { findReleasedTimeShare } from "../escrow/releases.repository";
import type {
  CreateEmergencyRequest,
  EmergencyOptions,
  EmergencyRequestView,
  ReviewDetail,
} from "@wfi/contracts";
import { AuditAction, users, type Db } from "@wfi/db";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  newId,
  type Clock,
  type Logger,
  type MailMessage,
  type Mailer,
} from "@wfi/server";
import { eq } from "drizzle-orm";
import { recordAudit } from "@wfi/db";
import type { AppConfig } from "../../app";
import type { Authenticated, RequestContext } from "../auth/auth.service";
import {
  emergencyApprovedEmail,
  emergencyQuestionEmail,
  emergencyRefusedEmail,
  emergencyRequestedEmail,
  emergencyReviewerEmail,
} from "../notifications/templates";
import { vaultRepository as vault } from "../vault/vault.repository";
import { emergencyRepository as repo } from "./emergency.repository";

const HOUR = 60 * 60 * 1000;

type Deps = {
  db: Db;
  clock: Clock;
  mailer: Mailer;
  logger: Logger;
  config: Pick<AppConfig, "emergency" | "appOrigin">;
  requireVaultPassword: (
    auth: Authenticated,
    proof: string,
    context: RequestContext,
  ) => Promise<unknown>;
};

type Row = NonNullable<Awaited<ReturnType<typeof repo.find>>>;

export function createEmergencyService({
  db,
  clock,
  mailer,
  logger,
  config,
  requireVaultPassword,
}: Deps) {
  const { emergency } = config;
  const iso = (d: Date) => d.toISOString();

  /** A failed email never undoes a decision; it is logged and the app still shows the state. */
  async function notify(message: MailMessage) {
    try {
      await mailer.send(message);
    } catch (error) {
      logger.error({ err: error }, "emergency email failed");
    }
  }

  async function ownerEmail(userId: string) {
    const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
    return row?.email;
  }

  async function toView(row: Row): Promise<EmergencyRequestView> {
    const messages = await repo.messages(db, row.id);
    return {
      id: row.id,
      status: row.status,
      reasonCategory: row.reasonCategory,
      createdAt: iso(row.createdAt),
      answerDueAt: iso(row.answerDueAt),
      releaseAt: row.releaseAt ? iso(row.releaseAt) : null,
      decidedAt: row.decidedAt ? iso(row.decidedAt) : null,
      messages: messages.map((m) => ({
        author: m.author,
        body: m.body,
        createdAt: iso(m.createdAt),
      })),
    };
  }

  /** The owner's own item, finished and not being deleted. Anything else looks like it does not exist. */
  async function ownedItem(auth: Authenticated, itemId: string) {
    const item = await vault.findOwned(db, auth.user.id, itemId);
    if (!item || item.status === "uploading") throw new NotFoundError("Item not found.");
    return item;
  }

  function requireReviewer(auth: Authenticated) {
    if (!emergency.reviewerEmails.includes(auth.user.email.toLowerCase())) {
      throw new ForbiddenError("You are not a reviewer.");
    }
  }

  /** A reviewer decides about other people's items only. */
  async function reviewable(auth: Authenticated, id: string) {
    requireReviewer(auth);
    const row = await repo.find(db, id);
    if (!row || row.ownerId === auth.user.id) {
      throw row
        ? new ForbiddenError("You cannot review your own request.")
        : new NotFoundError("Request not found.");
    }
    return row;
  }

  async function audit(
    auth: Authenticated,
    action: (typeof AuditAction)[keyof typeof AuditAction],
    targetId: string,
    context: RequestContext,
    tx: Db = db,
  ) {
    await recordAudit(tx, {
      occurredAt: clock.now(),
      actorType: "user",
      actorId: auth.user.id,
      action,
      targetType: "emergency_request",
      targetId,
      outcome: "success",
      requestId: context.requestId,
    });
  }

  return {
    options(): EmergencyOptions {
      return {
        reasons: emergency.reasons,
        waitHours: emergency.waitHours,
        answerHours: emergency.answerHours,
        maxMessageChars: 4000,
      };
    },

    // ---- The owner's side ----

    async request(
      auth: Authenticated,
      itemId: string,
      input: CreateEmergencyRequest,
      context: RequestContext,
    ): Promise<EmergencyRequestView> {
      const item = await ownedItem(auth, itemId);
      if (!emergency.reasons.some((r) => r.id === input.reasonCategory)) {
        throw new ValidationError([
          { field: "reasonCategory", message: "Choose one of the listed reasons." },
        ]);
      }
      await requireVaultPassword(auth, input.passwordProof, context);
      const now = clock.now();
      if (item.status !== "locked") throw new ConflictError("This item is waiting to be deleted.");
      if (item.unlockAt! <= now) {
        throw new ConflictError("This item can already be opened, so there is nothing to ask for.");
      }

      const id = newId();
      await db.transaction(async (tx) => {
        const created = await repo.insertRequest(tx, {
          id,
          itemId,
          status: "submitted",
          reasonCategory: input.reasonCategory,
          answerDueAt: new Date(now.getTime() + emergency.answerHours * HOUR),
          createdAt: now,
          updatedAt: now,
        });
        if (!created)
          throw new ConflictError("There is already an emergency request for this item.");
        await repo.insertMessage(tx, {
          id: newId(),
          requestId: id,
          author: "user",
          body: input.message,
          createdAt: now,
        });
        await audit(auth, AuditAction.EmergencyRequested, id, context, tx);
      });

      await notify(
        emergencyRequestedEmail(auth.user.email, config.appOrigin, emergency.answerHours),
      );
      for (const to of emergency.reviewerEmails) {
        await notify(emergencyReviewerEmail(to, config.appOrigin));
      }
      return toView((await repo.find(db, id))!);
    },

    async view(auth: Authenticated, itemId: string) {
      await ownedItem(auth, itemId);
      const row = await repo.latestForItem(db, itemId);
      return { request: row ? await toView(row) : null };
    },

    /** The owner answers a question, or adds detail, while the request is still open. */
    async addMessage(auth: Authenticated, itemId: string, body: string) {
      await ownedItem(auth, itemId);
      const row = await repo.latestForItem(db, itemId);
      if (!row || !["submitted", "in_review"].includes(row.status)) {
        throw new ConflictError("There is no open request to answer.");
      }
      await repo.insertMessage(db, {
        id: newId(),
        requestId: row.id,
        author: "user",
        body,
        createdAt: clock.now(),
      });
    },

    /** The owner can withdraw until the item has been released. */
    async cancel(auth: Authenticated, itemId: string, context: RequestContext) {
      await ownedItem(auth, itemId);
      const row = await repo.latestForItem(db, itemId);
      const now = clock.now();
      await db.transaction(async (tx) => {
        const moved =
          row !== null &&
          (await repo.transition(tx, row.id, ["submitted", "in_review", "approved"], {
            status: "cancelled",
            updatedAt: now,
          }));
        if (!moved) throw new ConflictError("There is no request that can still be cancelled.");
        await audit(auth, AuditAction.EmergencyCancelled, row!.id, context, tx);
      });
    },

    /** T in plain form, once it has been released. Without a release there is nothing to give. */
    async timeShare(auth: Authenticated, itemId: string, context: RequestContext) {
      const item = await ownedItem(auth, itemId);
      const timeShare = item.lockId ? await findReleasedTimeShare(db, item.lockId) : null;
      if (!timeShare) throw new NotFoundError("Nothing has been released for this item.");
      await recordAudit(db, {
        occurredAt: clock.now(),
        actorType: "user",
        actorId: auth.user.id,
        action: AuditAction.TimeShareRead,
        targetType: "vault_item",
        targetId: itemId,
        outcome: "success",
        requestId: context.requestId,
      });
      return { timeShare };
    },

    // ---- The reviewer's side ----

    async queue(auth: Authenticated) {
      requireReviewer(auth);
      const now = clock.now();
      const rows = (await repo.queue(db)).filter((r) => r.ownerId !== auth.user.id);
      return {
        requests: rows.map((r) => ({
          id: r.id,
          status: r.status,
          reasonCategory: r.reasonCategory,
          createdAt: iso(r.createdAt),
          answerDueAt: iso(r.answerDueAt),
          overdue: r.answerDueAt <= now,
        })),
      };
    },

    async detail(auth: Authenticated, id: string): Promise<ReviewDetail> {
      const row = await reviewable(auth, id);
      return {
        ...(await toView(row)),
        itemLockedAt: iso(row.itemLockedAt),
        itemUnlockAt: iso(row.itemUnlockAt),
      };
    },

    async ask(auth: Authenticated, id: string, body: string) {
      const row = await reviewable(auth, id);
      const now = clock.now();
      await db.transaction(async (tx) => {
        const moved = await repo.transition(tx, id, ["submitted", "in_review"], {
          status: "in_review",
          updatedAt: now,
        });
        if (!moved) throw new ConflictError("This request is no longer open.");
        await repo.insertMessage(tx, {
          id: newId(),
          requestId: id,
          author: "reviewer",
          body,
          createdAt: now,
        });
      });
      const email = await ownerEmail(row.ownerId);
      if (email) await notify(emergencyQuestionEmail(email, config.appOrigin));
    },

    async decide(
      auth: Authenticated,
      id: string,
      input: { decision: "approve" | "refuse"; note?: string | undefined },
      context: RequestContext,
    ) {
      const row = await reviewable(auth, id);
      const now = clock.now();
      const approve = input.decision === "approve";
      await db.transaction(async (tx) => {
        const moved = await repo.transition(tx, id, ["submitted", "in_review"], {
          status: approve ? "approved" : "refused",
          decidedBy: auth.user.id,
          decidedAt: now,
          decisionNote: input.note ?? null,
          releaseAt: approve ? new Date(now.getTime() + emergency.waitHours * HOUR) : null,
          updatedAt: now,
        });
        if (!moved) throw new ConflictError("This request is no longer open.");
        await audit(
          auth,
          approve ? AuditAction.EmergencyApproved : AuditAction.EmergencyRefused,
          id,
          context,
          tx,
        );
      });
      const email = await ownerEmail(row.ownerId);
      if (email) {
        await notify(
          approve
            ? emergencyApprovedEmail(email, config.appOrigin, emergency.waitHours)
            : emergencyRefusedEmail(email, config.appOrigin),
        );
      }
    },
  };
}

export type EmergencyService = ReturnType<typeof createEmergencyService>;
