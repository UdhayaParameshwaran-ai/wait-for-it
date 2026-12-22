import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { b64, dbTestApp, signInWithVault, superuserQuery, testConfig } from "../../test/helpers";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
/** A new reviewer address for every test, since the database keeps accounts between tests. */
let REVIEWER = "";
let reviewerSession: ReturnType<typeof signInWithVault> | undefined;

let ctx: ReturnType<typeof dbTestApp>;
afterEach(async () => {
  await ctx?.app.close();
});

const app = () => {
  REVIEWER = `reviewer-${randomUUID()}@example.com`;
  reviewerSession = undefined;
  return dbTestApp({
    config: {
      emergency: { ...testConfig.emergency, reviewerEmails: [REVIEWER] },
    },
  });
};

/** A locked item for a user, written straight to the database: these tests are about what happens next. */
async function lockedItemFor(userId: string, unlockInDays = 30) {
  const lockId = randomUUID();
  const id = randomUUID();
  const now = ctx.clock.now();
  await superuserQuery(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 5, $2, $3)`,
    [lockId, new Date(now.getTime() + unlockInDays * DAY), now],
  );
  const blob = randomBytes(32);
  await superuserQuery(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, 'locked', $3, 10, $4, $5, $5, $5)`,
    [id, userId, lockId, randomUUID(), blob],
  );
  return { id, lockId };
}

async function owner() {
  const user = await signInWithVault(ctx);
  return { ...user, item: await lockedItemFor(user.userId) };
}

/** A signed-in reviewer: an account whose email is on the reviewer list. */
async function reviewer() {
  reviewerSession ??= signInWithVault(ctx, REVIEWER);
  return reviewerSession;
}

const ask = (u: Awaited<ReturnType<typeof owner>>, body: object = {}) =>
  u.send("POST", `/v1/vault/items/${u.item.id}/emergency`, {
    passwordProof: u.proof,
    reasonCategory: "medical",
    message: "I need the recovery details for a hospital bill.",
    ...body,
  });

describe("GET /v1/emergency/options", () => {
  it("gives the configured valid reasons and the waiting times", async () => {
    ctx = app();
    const { send } = await signInWithVault(ctx);
    const res = await send("GET", "/v1/emergency/options");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      reasons: testConfig.emergency.reasons,
      waitHours: 72,
      answerHours: 24,
      maxMessageChars: 4000,
    });
    expect((await ctx.app.inject({ method: "GET", url: "/v1/emergency/options" })).statusCode).toBe(
      401,
    );
  });
});

describe("GET /v1/me", () => {
  it("says whether you are a reviewer, so the app can show the review page", async () => {
    ctx = app();
    const rev = await reviewer();
    const regular = await signInWithVault(ctx);
    expect((await rev.send("GET", "/v1/me")).json().isReviewer).toBe(true);
    expect((await regular.send("GET", "/v1/me")).json().isReviewer).toBe(false);
  });
});

describe("asking for emergency access", () => {
  it("needs the vault password, and starts nothing without it", async () => {
    ctx = app();
    const u = await owner();
    const res = await ask(u, { passwordProof: b64(32) });
    expect(res.statusCode).toBe(403);
    expect((await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json()).toEqual({
      request: null,
    });
  });

  it("records the request with its reason, promises an answer within a day, and tells the reviewer", async () => {
    ctx = app();
    const u = await owner();
    const started = ctx.clock.now();
    const res = await ask(u);
    expect(res.statusCode, res.body).toBe(201);
    const view = res.json();
    expect(view).toMatchObject({
      status: "submitted",
      reasonCategory: "medical",
      answerDueAt: new Date(started.getTime() + DAY).toISOString(),
      releaseAt: null,
      decidedAt: null,
      messages: [{ author: "user", body: "I need the recovery details for a hospital bill." }],
    });
    expect((await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request.id).toBe(
      view.id,
    );

    // The reviewer is alerted without the reason text; the owner gets a confirmation.
    const toReviewer = ctx.mailer.sent.filter((m) => m.to === REVIEWER);
    expect(toReviewer).toHaveLength(1);
    expect(toReviewer[0]!.text).not.toContain("hospital");
    expect(ctx.mailer.sent.some((m) => m.to === u.email && /emergency/i.test(m.subject))).toBe(
      true,
    );

    const audit = await superuserQuery<{ action: string }>(
      "select action from audit.events where target_id = $1",
      [view.id],
    );
    expect(audit).toEqual([{ action: "emergency.requested" }]);
  });

  it("accepts only configured reasons and a real message", async () => {
    ctx = app();
    const u = await owner();
    expect((await ask(u, { reasonCategory: "curiosity" })).statusCode).toBe(400);
    expect((await ask(u, { message: "   " })).statusCode).toBe(400);
    expect((await ask(u, { message: "x".repeat(4001) })).statusCode).toBe(400);
  });

  it("works only while the item is locked, is not already being deleted, and has no other live request", async () => {
    ctx = app();
    const u = await owner();
    expect((await ask(u)).statusCode).toBe(201);
    expect((await ask(u)).statusCode).toBe(409);

    // After the unlock date there is nothing to ask for.
    const past = await lockedItemFor(u.userId, 1);
    ctx.clock.advance(2 * DAY);
    const late = await u.send("POST", `/v1/vault/items/${past.id}/emergency`, {
      passwordProof: u.proof,
      reasonCategory: "medical",
      message: "too late",
    });
    expect(late.statusCode).toBe(409);
  });

  it("refuses an item that is waiting to be deleted, and another user's item", async () => {
    ctx = app();
    const u = await owner();
    await superuserQuery("update vault.items set status = 'deletion_pending' where id = $1", [
      u.item.id,
    ]);
    expect((await ask(u)).statusCode).toBe(409);

    const other = await owner();
    const stranger = await signInWithVault(ctx);
    const res = await stranger.send("POST", `/v1/vault/items/${other.item.id}/emergency`, {
      passwordProof: stranger.proof,
      reasonCategory: "medical",
      message: "not mine",
    });
    expect(res.statusCode).toBe(404);
    expect(
      (await stranger.send("GET", `/v1/vault/items/${other.item.id}/emergency`)).statusCode,
    ).toBe(404);
  });

  it("can be cancelled by the owner until the item is released, and then asked for again", async () => {
    ctx = app();
    const u = await owner();
    await ask(u);
    expect((await u.send("DELETE", `/v1/vault/items/${u.item.id}/emergency`)).statusCode).toBe(204);
    expect(
      (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request.status,
    ).toBe("cancelled");
    expect((await u.send("DELETE", `/v1/vault/items/${u.item.id}/emergency`)).statusCode).toBe(409);
    expect((await ask(u)).statusCode).toBe(201);
  });

  it("lets the owner answer a follow-up question", async () => {
    ctx = app();
    const u = await owner();
    await ask(u);
    const rev = await reviewer();
    const request = (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request;
    await rev.send("POST", `/v1/review/requests/${request.id}/messages`, {
      message: "Which hospital?",
    });
    const answer = await u.send("POST", `/v1/vault/items/${u.item.id}/emergency/messages`, {
      message: "City Care",
    });
    expect(answer.statusCode).toBe(201);
    const after = (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request;
    expect(after.messages.map((m: { author: string }) => m.author)).toEqual([
      "user",
      "reviewer",
      "user",
    ]);
    // Nothing to answer once it has ended.
    await u.send("DELETE", `/v1/vault/items/${u.item.id}/emergency`);
    expect(
      (await u.send("POST", `/v1/vault/items/${u.item.id}/emergency/messages`, { message: "more" }))
        .statusCode,
    ).toBe(409);
  });
});

describe("the reviewer", () => {
  async function pending() {
    const u = await owner();
    const request = (await ask(u)).json();
    return { u, request, rev: await reviewer() };
  }

  it("is only someone on the reviewer list", async () => {
    ctx = app();
    const { u, request } = await pending();
    for (const url of ["/v1/review/requests", `/v1/review/requests/${request.id}`]) {
      expect((await u.send("GET", url)).statusCode).toBe(403);
    }
    expect(
      (await u.send("POST", `/v1/review/requests/${request.id}/decision`, { decision: "approve" }))
        .statusCode,
    ).toBe(403);
    expect((await ctx.app.inject({ method: "GET", url: "/v1/review/requests" })).statusCode).toBe(
      401,
    );
  });

  it("sees a queue, oldest first, that marks what is overdue", async () => {
    ctx = app();
    const first = await pending();
    ctx.clock.advance(2 * HOUR);
    ctx.clock.advance(23 * HOUR);
    const second = await pending();
    const { requests } = (await first.rev.send("GET", "/v1/review/requests")).json();
    const mine = requests.filter((r: { id: string }) =>
      [first.request.id, second.request.id].includes(r.id),
    );
    expect(mine.map((r: { id: string }) => r.id)).toEqual([first.request.id, second.request.id]);
    expect(mine.map((r: { overdue: boolean }) => r.overdue)).toEqual([true, false]);
  });

  it("sees the conversation and dates, but not who asked or what is inside", async () => {
    ctx = app();
    const { u, request, rev } = await pending();
    const detail = (await rev.send("GET", `/v1/review/requests/${request.id}`)).json();
    expect(detail.messages[0].body).toContain("hospital");
    expect(JSON.stringify(detail)).not.toContain(u.email);
    expect(JSON.stringify(detail)).not.toContain(u.item.id);
    expect(Object.keys(detail)).toContain("itemUnlockAt");
  });

  it("cannot review a request for their own item", async () => {
    ctx = app();
    const rev = await reviewer();
    const item = await lockedItemFor(rev.userId);
    const res = await rev.send("POST", `/v1/vault/items/${item.id}/emergency`, {
      passwordProof: rev.proof,
      reasonCategory: "medical",
      message: "my own",
    });
    expect(res.statusCode).toBe(201);
    const own = res.json();
    expect(
      (await rev.send("POST", `/v1/review/requests/${own.id}/decision`, { decision: "approve" }))
        .statusCode,
    ).toBe(403);
    expect((await rev.send("GET", `/v1/review/requests/${own.id}`)).statusCode).toBe(403);
    const queue = (await rev.send("GET", "/v1/review/requests")).json().requests;
    expect(queue.map((r: { id: string }) => r.id)).not.toContain(own.id);
  });

  it("asks a follow-up question, which moves the request to in review and emails the owner", async () => {
    ctx = app();
    const { u, request, rev } = await pending();
    const sent = ctx.mailer.sent.length;
    const res = await rev.send("POST", `/v1/review/requests/${request.id}/messages`, {
      message: "Can you say more?",
    });
    expect(res.statusCode).toBe(201);
    const view = (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request;
    expect(view.status).toBe("in_review");
    expect(view.messages.at(-1)).toMatchObject({ author: "reviewer", body: "Can you say more?" });
    const mail = ctx.mailer.sent.slice(sent).filter((m) => m.to === u.email);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).not.toContain("Can you say more");
  });

  it("approves: the release is due after the waiting period, the owner is told, and can still cancel", async () => {
    ctx = app();
    const { u, request, rev } = await pending();
    const at = ctx.clock.now();
    const res = await rev.send("POST", `/v1/review/requests/${request.id}/decision`, {
      decision: "approve",
      note: "Documents look right",
    });
    expect(res.statusCode).toBe(204);
    const view = (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request;
    expect(view).toMatchObject({
      status: "approved",
      releaseAt: new Date(at.getTime() + 72 * HOUR).toISOString(),
      decidedAt: at.toISOString(),
    });
    expect(ctx.mailer.sent.some((m) => m.to === u.email && /approved/i.test(m.subject))).toBe(true);
    expect((await u.send("DELETE", `/v1/vault/items/${u.item.id}/emergency`)).statusCode).toBe(204);
    const audit = await superuserQuery<{ action: string; actor_type: string }>(
      "select action, actor_type from audit.events where target_id = $1 order by occurred_at, id",
      [request.id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      "emergency.requested",
      "emergency.approved",
      "emergency.cancelled",
    ]);
  });

  it("refuses, and a decision cannot be made twice or on a cancelled request", async () => {
    ctx = app();
    const { u, request, rev } = await pending();
    expect(
      (
        await rev.send("POST", `/v1/review/requests/${request.id}/decision`, {
          decision: "refuse",
          note: "No",
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await u.send("GET", `/v1/vault/items/${u.item.id}/emergency`)).json().request.status,
    ).toBe("refused");
    expect(
      (
        await rev.send("POST", `/v1/review/requests/${request.id}/decision`, {
          decision: "approve",
        })
      ).statusCode,
    ).toBe(409);

    const second = await owner();
    const secondRequest = (await ask(second)).json();
    await second.send("DELETE", `/v1/vault/items/${second.item.id}/emergency`);
    expect(
      (
        await rev.send("POST", `/v1/review/requests/${secondRequest.id}/decision`, {
          decision: "approve",
        })
      ).statusCode,
    ).toBe(409);
  });
});

describe("GET /v1/vault/items/:id/time-share", () => {
  it("gives nothing before a release, and the plain time share after one", async () => {
    ctx = app();
    const u = await owner();
    expect((await u.send("GET", `/v1/vault/items/${u.item.id}/time-share`)).statusCode).toBe(404);

    const request = (await ask(u)).json();
    const t = randomBytes(32);
    await superuserQuery(
      "insert into escrow.releases (id, lock_id, reason, emergency_request_id, time_share, released_at) values ($1, $2, 'emergency', $3, $4, now())",
      [randomUUID(), u.item.lockId, request.id, t],
    );
    const res = await u.send("GET", `/v1/vault/items/${u.item.id}/time-share`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ timeShare: t.toString("base64") });
    const detail = (await u.send("GET", `/v1/vault/items/${u.item.id}`)).json();
    expect(detail.timeShare.released).toBe(true);

    const audit = await superuserQuery(
      "select action from audit.events where target_id = $1 and action = 'vault.time_share_read'",
      [u.item.id],
    );
    expect(audit).toHaveLength(1);

    const stranger = await signInWithVault(ctx);
    expect((await stranger.send("GET", `/v1/vault/items/${u.item.id}/time-share`)).statusCode).toBe(
      404,
    );
  });
});
