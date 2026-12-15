import type { Me, SessionInfo } from "@wfi/contracts";
import { AuditAction, recordAudit, type Db } from "@wfi/db";
import { newId, UnauthenticatedError, type Clock, type Logger, type Mailer } from "@wfi/server";

import { signInLinkEmail } from "../notifications/templates";
import { authRepository as repo, type SessionRow, type UserRow } from "./auth.repository";
import { describeDevice } from "./device-label";
import { hashToken, newToken } from "./tokens";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LINKS_PER_LIFETIME = 3;
const RECOVERY_CHECK_EVERY = 365 * DAY;

export type AuthConfig = {
  appOrigin: string;
  signInLinkMinutes: number;
  sessionMaxAgeDays: number;
  sessionIdleDays: number;
  emergency: { reviewerEmails: string[] };
};

export type AuthDeps = { db: Db; clock: Clock; mailer: Mailer; logger: Logger; config: AuthConfig };

export type Authenticated = { session: SessionRow; user: UserRow };

export type RequestContext = { requestId: string; userAgent?: string };

export function toMe(user: UserRow, now: Date, reviewerEmails: string[]): Me {
  const lastCheck = user.lastRecoveryCheckAt ?? user.vaultSetupAt;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    isReviewer: reviewerEmails.includes(user.email.toLowerCase()),
    vaultSetUp: user.vaultSetupAt !== null,
    recoveryCheckDue:
      lastCheck !== null && now.getTime() - lastCheck.getTime() >= RECOVERY_CHECK_EVERY,
  };
}

export function createAuthService({ db, clock, mailer, logger, config }: AuthDeps) {
  const linkLifetime = config.signInLinkMinutes * MINUTE;

  async function startSession(userId: string, context: RequestContext) {
    const now = clock.now();
    const { token, hash } = newToken();
    await repo.insertSession(db, {
      id: newId(),
      tokenHash: hash,
      userId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + config.sessionMaxAgeDays * DAY),
      recentAuthAt: now,
      deviceLabel: describeDevice(context.userAgent),
    });
    return token;
  }

  return {
    sessionMaxAgeSeconds: config.sessionMaxAgeDays * 24 * 60 * 60,

    /** Same reply whatever happens, so the response never says whether an account exists. */
    async requestEmailLink(email: string) {
      const now = clock.now();
      const recent = await repo.countLinksSince(db, email, new Date(now.getTime() - linkLifetime));
      if (recent >= LINKS_PER_LIFETIME) {
        logger.info("sign-in link not sent: too many recent links for this address");
        return;
      }
      const { token, hash } = newToken();
      await repo.insertSignInToken(db, {
        tokenHash: hash,
        email,
        createdAt: now,
        expiresAt: new Date(now.getTime() + linkLifetime),
      });
      // The token travels in the URL fragment, which browsers never send to a server.
      const link = `${config.appOrigin}/auth/link#token=${token}`;
      await mailer.send(signInLinkEmail(email, link, config.signInLinkMinutes));
    },

    async verifyEmailLink(token: string, context: RequestContext) {
      const now = clock.now();
      const user = await db.transaction(async (tx) => {
        const email = await repo.consumeSignInToken(tx, hashToken(token), now);
        if (!email)
          throw new UnauthenticatedError("This sign-in link has expired or was already used.");
        const user = await repo.upsertVerifiedUser(tx, { id: newId(), email, now });
        await repo.addIdentity(tx, {
          id: newId(),
          userId: user.id,
          provider: "email",
          createdAt: now,
        });
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: user.id,
          action: AuditAction.SignedIn,
          outcome: "success",
          requestId: context.requestId,
          details: { method: "email" },
        });
        return user;
      });
      const sessionToken = await startSession(user.id, context);
      return { sessionToken, me: toMe(user, now, config.emergency.reviewerEmails) };
    },

    /** Signs in a Google account: matched by Google's permanent ID, then by verified email. */
    async signInWithGoogle(
      profile: { subject: string; email?: string; emailVerified: boolean },
      context: RequestContext,
    ) {
      const now = clock.now();
      const user = await db.transaction(async (tx) => {
        let user = await repo.findUserByIdentity(tx, "google", profile.subject);
        if (!user) {
          if (!profile.email || !profile.emailVerified) {
            throw new UnauthenticatedError("Google did not confirm this email address.");
          }
          user = await repo.upsertVerifiedUser(tx, { id: newId(), email: profile.email, now });
          await repo.addIdentity(tx, {
            id: newId(),
            userId: user.id,
            provider: "google",
            providerSubject: profile.subject,
            createdAt: now,
          });
        }
        await recordAudit(tx, {
          occurredAt: now,
          actorType: "user",
          actorId: user.id,
          action: AuditAction.SignedIn,
          outcome: "success",
          requestId: context.requestId,
          details: { method: "google" },
        });
        return user;
      });
      return {
        sessionToken: await startSession(user.id, context),
        me: toMe(user, now, config.emergency.reviewerEmails),
      };
    },

    /** Returns the signed-in user for a cookie value, or null. Ends sessions that have run out. */
    async authenticate(token: string | undefined): Promise<Authenticated | null> {
      if (!token) return null;
      const found = await repo.findSessionWithUser(db, hashToken(token));
      if (!found) return null;
      const now = clock.now().getTime();
      const { session } = found;
      const idleFor = now - session.lastSeenAt.getTime();
      if (session.expiresAt.getTime() <= now || idleFor >= config.sessionIdleDays * DAY) {
        await repo.deleteSession(db, session.id);
        return null;
      }
      if (idleFor >= MINUTE) await repo.touchSession(db, session.id, new Date(now));
      return found;
    },

    async signOut(auth: Authenticated, context: RequestContext) {
      await db.transaction(async (tx) => {
        await repo.deleteSession(tx, auth.session.id);
        await recordAudit(tx, {
          occurredAt: clock.now(),
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.SignedOut,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    async signOutEverywhere(auth: Authenticated, context: RequestContext) {
      await db.transaction(async (tx) => {
        await repo.deleteSessionsOfUser(tx, auth.user.id);
        await recordAudit(tx, {
          occurredAt: clock.now(),
          actorType: "user",
          actorId: auth.user.id,
          action: AuditAction.SignedOutEverywhere,
          outcome: "success",
          requestId: context.requestId,
        });
      });
    },

    async listSessions(auth: Authenticated): Promise<SessionInfo[]> {
      const now = clock.now();
      const idleLimit = config.sessionIdleDays * DAY;
      const rows = await repo.listSessions(db, auth.user.id, now);
      return rows
        .filter((s) => now.getTime() - s.lastSeenAt.getTime() < idleLimit)
        .map((s) => ({
          id: s.id,
          deviceLabel: s.deviceLabel,
          createdAt: s.createdAt.toISOString(),
          lastSeenAt: s.lastSeenAt.toISOString(),
          current: s.id === auth.session.id,
        }));
    },

    me(auth: Authenticated) {
      return toMe(auth.user, clock.now(), config.emergency.reviewerEmails);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
