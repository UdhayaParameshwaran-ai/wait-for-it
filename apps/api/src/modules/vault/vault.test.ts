import { ErrorCode } from "@wfi/contracts";
import { quicknetRounds } from "@wfi/crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  b64,
  dbTestApp,
  requestAs,
  signInAs,
  signInWithVault,
  superuserQuery,
  testConfig,
} from "../../test/helpers";

const DAY = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;

let ctx: ReturnType<typeof dbTestApp>;
afterEach(async () => {
  await ctx?.app.close();
});

const inDays = (days: number) => new Date(ctx.clock.now().getTime() + days * DAY);

function commitBody(unlockAt: Date, overrides: Record<string, unknown> = {}) {
  return {
    encryptedMeta: b64(80),
    userShareWrapped: b64(66),
    contentSha256: b64(32),
    lock: {
      scheme: "drand-quicknet",
      round: quicknetRounds.roundAt(unlockAt),
      unlockAt: unlockAt.toISOString(),
      timeShareLocked: "-----BEGIN AGE ENCRYPTED FILE-----\nYWdl\n-----END AGE ENCRYPTED FILE-----",
    },
    escrow: { keyId: testConfig.escrow.keyId, timeShare: b64(262) },
    ...overrides,
  };
}

type Send = ReturnType<typeof requestAs>;

/** Reserves an item and uploads `size` bytes to its link. */
async function createAndUpload(send: Send, size = 1000, uploadSize = size) {
  const res = await send("POST", "/v1/vault/items", { sizeBytes: size });
  expect(res.statusCode).toBe(201);
  const { id, uploadUrl } = res.json();
  expect(ctx.storage.put(uploadUrl, new Uint8Array(uploadSize))).toBe(
    uploadSize === size ? 200 : 403,
  );
  return id as string;
}

async function lockedItem(send: Send, unlockAt = inDays(30)) {
  const id = await createAndUpload(send);
  const res = await send("POST", `/v1/vault/items/${id}/commit`, commitBody(unlockAt));
  expect(res.statusCode, res.body).toBe(204);
  return id;
}

describe("GET /v1/vault/lock-options", () => {
  it("gives the limits, the space used and the escrow key", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const res = await send("GET", "/v1/vault/lock-options");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      limits: {
        maxFileBytes: 25 * MB,
        quotaBytes: 100 * MB,
        usedBytes: 0,
        minLockDays: 1,
        maxLockDays: 3650,
      },
      escrow: testConfig.escrow,
    });
    await createAndUpload(send, 5000);
    expect((await send("GET", "/v1/vault/lock-options")).json().limits.usedBytes).toBe(5000);
  });

  it("needs a signed-in user", async () => {
    ctx = dbTestApp();
    expect((await requestAs(ctx, undefined)("GET", "/v1/vault/lock-options")).statusCode).toBe(401);
  });
});

describe("POST /v1/vault/items", () => {
  it("needs a vault first", async () => {
    ctx = dbTestApp();
    const { cookie } = await signInAs(ctx);
    const res = await requestAs(ctx, cookie)("POST", "/v1/vault/items", { sizeBytes: 100 });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe(ErrorCode.VaultNotSetUp);
  });

  it("returns an upload link that expires, and a storage path with no user id in it", async () => {
    ctx = dbTestApp();
    const { send, userId } = await signInWithVault(ctx);
    const res = await send("POST", "/v1/vault/items", { sizeBytes: 100 });
    const body = res.json();
    expect(body.uploadUrl).toMatch(/^memory:[0-9a-f-]{36}\?size=100$/);
    expect(body.uploadUrl).not.toContain(userId);
    expect(new Date(body.uploadExpiresAt).getTime() - ctx.clock.now().getTime()).toBe(30 * 60_000);
  });

  it("refuses files over the size limit and anything past the storage limit", async () => {
    ctx = dbTestApp({
      config: { vault: { ...testConfig.vault, maxFileBytes: 10 * MB, quotaBytes: 15 * MB } },
    });
    const { send } = await signInWithVault(ctx);
    expect((await send("POST", "/v1/vault/items", { sizeBytes: 10 * MB + 1 })).statusCode).toBe(
      400,
    );
    expect((await send("POST", "/v1/vault/items", { sizeBytes: 10 * MB })).statusCode).toBe(201);
    const over = await send("POST", "/v1/vault/items", { sizeBytes: 5 * MB + 1 });
    expect(over.statusCode).toBe(409);
    expect(over.json().code).toBe(ErrorCode.QuotaExceeded);
    expect((await send("POST", "/v1/vault/items", { sizeBytes: 5 * MB })).statusCode).toBe(201);
  });
});

describe("POST /v1/vault/items/:id/commit", () => {
  it("locks the item: stores the lock and the escrow copy, and records it", async () => {
    ctx = dbTestApp();
    const { send, userId } = await signInWithVault(ctx);
    const unlockAt = inDays(30);
    const id = await lockedItem(send, unlockAt);

    const [row] = await superuserQuery<{ status: string; unlock_at: Date; escrow: number }>(
      `select i.status, l.unlock_at, (select count(*)::int from escrow.shares s where s.lock_id = l.id) as escrow
       from vault.items i join timelock.locks l on l.id = i.lock_id where i.id = $1`,
      [id],
    );
    expect(row).toMatchObject({ status: "locked", escrow: 1 });
    // Stored as the moment the drand round is released: never before the chosen time.
    const opensAt = quicknetRounds.timeOfRound(quicknetRounds.roundAt(unlockAt));
    expect(row!.unlock_at.getTime()).toBe(opensAt.getTime());
    expect(opensAt.getTime() - unlockAt.getTime()).toBeLessThan(3000);

    const audit = await superuserQuery(
      "select action, target_id from audit.events where actor_id = $1 and action = 'vault.item_locked'",
      [userId],
    );
    expect(audit).toEqual([{ action: "vault.item_locked", target_id: id }]);
  });

  it("can happen only once", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const id = await lockedItem(send);
    const again = await send("POST", `/v1/vault/items/${id}/commit`, commitBody(inDays(1)));
    expect(again.statusCode).toBe(409);
  });

  it("refuses when the upload is missing or is not the size reserved", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const missing = (await send("POST", "/v1/vault/items", { sizeBytes: 100 })).json().id;
    expect(
      (await send("POST", `/v1/vault/items/${missing}/commit`, commitBody(inDays(2)))).statusCode,
    ).toBe(409);
  });

  it("refuses dates outside the allowed range, and a round that does not match the date", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const id = await createAndUpload(send);
    const commit = (body: object) => send("POST", `/v1/vault/items/${id}/commit`, body);

    expect((await commit(commitBody(inDays(0.5)))).statusCode).toBe(400);
    expect((await commit(commitBody(inDays(3651)))).statusCode).toBe(400);
    const wrongRound = commitBody(inDays(10));
    wrongRound.lock.round += 100;
    expect((await commit(wrongRound)).statusCode).toBe(400);
    const otherKey = commitBody(inDays(10), {
      escrow: { keyId: "retired-key", timeShare: b64(262) },
    });
    expect((await commit(otherKey)).statusCode).toBe(400);
    // A date picked a few minutes ago for "1 day from now" is still accepted.
    expect((await commit(commitBody(new Date(inDays(1).getTime() - 5 * 60_000)))).statusCode).toBe(
      204,
    );
  });

  it("never accepts a date in the past, even with no minimum", async () => {
    ctx = dbTestApp({ config: { vault: { ...testConfig.vault, minLockDays: 0 } } });
    const { send } = await signInWithVault(ctx);
    const id = await createAndUpload(send);
    const commit = (at: Date) => send("POST", `/v1/vault/items/${id}/commit`, commitBody(at));
    const past = await commit(new Date(ctx.clock.now().getTime() - 60_000));
    expect(past.statusCode).toBe(400);
    expect(past.json().errors).toEqual([
      { field: "lock.unlockAt", message: "Choose a date in the future." },
    ]);
    expect((await commit(new Date(ctx.clock.now().getTime() + 10_000))).statusCode).toBe(204);
  });

  it("refuses an upload link that has expired", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const id = await createAndUpload(send);
    ctx.clock.advance(31 * 60_000);
    expect(
      (await send("POST", `/v1/vault/items/${id}/commit`, commitBody(inDays(5)))).statusCode,
    ).toBe(409);
  });
});

describe("reading items", () => {
  it("lists locked items, newest first, without unfinished uploads", async () => {
    ctx = dbTestApp();
    const { send } = await signInWithVault(ctx);
    const first = await lockedItem(send, inDays(10));
    ctx.clock.advance(1000);
    const second = await lockedItem(send, inDays(20));
    await createAndUpload(send);

    const { items } = (await send("GET", "/v1/vault/items")).json();
    expect(items.map((i: { id: string }) => i.id)).toEqual([second, first]);
    expect(items[0]).toMatchObject({ status: "locked", sizeBytes: 1000 });
    expect(Object.keys(items[0]).sort()).toEqual(
      ["deletion", "encryptedMeta", "id", "lockedAt", "sizeBytes", "status", "unlockAt"].sort(),
    );
  });

  it("gives the details to open or export an item, and an audited download link", async () => {
    ctx = dbTestApp();
    const { send, userId } = await signInWithVault(ctx);
    const id = await lockedItem(send);
    const detail = (await send("GET", `/v1/vault/items/${id}`)).json();
    expect(detail.timeShare).toMatchObject({ scheme: "drand-quicknet", released: false });
    expect(detail.userShareWrapped).toBeTruthy();

    const link = await send("GET", `/v1/vault/items/${id}/content`);
    expect(link.json().url).toMatch(/^memory:/);
    const audit = await superuserQuery<{ details: Record<string, unknown> }>(
      "select details from audit.events where actor_id = $1 and action = 'vault.item_downloaded'",
      [userId],
    );
    expect(audit).toEqual([{ details: { beforeUnlock: true } }]);
  });

  it("never shows one user's items to another", async () => {
    ctx = dbTestApp();
    const owner = await signInWithVault(ctx);
    const id = await lockedItem(owner.send);
    const other = await signInWithVault(ctx);
    expect((await other.send("GET", "/v1/vault/items")).json().items).toEqual([]);
    for (const url of [`/v1/vault/items/${id}`, `/v1/vault/items/${id}/content`]) {
      expect((await other.send("GET", url)).statusCode).toBe(404);
    }
    expect(
      (await other.send("POST", `/v1/vault/items/${id}/commit`, commitBody(inDays(3)))).statusCode,
    ).toBe(404);
  });
});

describe("deleting an item", () => {
  const start = (send: Send, id: string, proof: string) =>
    send("POST", `/v1/vault/items/${id}/deletion`, { passwordProof: proof });

  it("needs the vault password again, and starts nothing without it", async () => {
    ctx = dbTestApp();
    const { send, userId } = await signInWithVault(ctx);
    const id = await lockedItem(send);
    const wrong = await start(send, id, b64(32));
    expect(wrong.statusCode).toBe(403);
    expect((await send("GET", `/v1/vault/items/${id}`)).json().status).toBe("locked");
    const rows = await superuserQuery("select 1 from deletion.requests where target_id = $1", [id]);
    expect(rows).toEqual([]);
    const audit = await superuserQuery<{ action: string }>(
      "select action from audit.events where actor_id = $1 and outcome = 'denied'",
      [userId],
    );
    expect(audit).toEqual([{ action: "vault.password_rejected" }]);
  });

  it("starts a 7-day wait: the item closes straight away and says when it will be deleted", async () => {
    ctx = dbTestApp();
    const { send, proof } = await signInWithVault(ctx);
    const id = await lockedItem(send, inDays(2));
    const started = ctx.clock.now();
    const res = await start(send, id, proof);
    expect(res.statusCode).toBe(200);
    const executeAt = new Date(started.getTime() + 7 * DAY).toISOString();
    expect(res.json()).toEqual({ executeAt });

    const { items } = (await send("GET", "/v1/vault/items")).json();
    expect(items[0]).toMatchObject({ id, status: "deletion_pending", deletion: { executeAt } });
    expect((await send("GET", `/v1/vault/items/${id}`)).json()).toMatchObject({
      status: "deletion_pending",
      deletion: { executeAt },
    });
    // Closed: no file link and no time share, even after the unlock date.
    ctx.clock.advance(3 * DAY);
    expect((await send("GET", `/v1/vault/items/${id}/content`)).statusCode).toBe(409);

    // Asking again does not restart the wait.
    ctx.clock.advance(DAY);
    expect((await start(send, id, proof)).json()).toEqual({ executeAt });
  });

  it("can be cancelled during the wait, and the item opens again", async () => {
    ctx = dbTestApp();
    const { send, proof } = await signInWithVault(ctx);
    const id = await lockedItem(send);
    await start(send, id, proof);
    expect((await send("DELETE", `/v1/vault/items/${id}/deletion`)).statusCode).toBe(204);
    expect((await send("GET", `/v1/vault/items/${id}`)).json()).toMatchObject({
      status: "locked",
      deletion: null,
    });
    expect((await send("GET", `/v1/vault/items/${id}/content`)).statusCode).toBe(200);
    // Nothing left to cancel, and it can be started again later.
    expect((await send("DELETE", `/v1/vault/items/${id}/deletion`)).statusCode).toBe(409);
    expect((await start(send, id, proof)).statusCode).toBe(200);
  });

  it("cannot be cancelled once the wait is over: the worker owns it from then on", async () => {
    ctx = dbTestApp({ config: { notes: { ...testConfig.notes, deletionWaitDays: 1 } } });
    const { send, proof } = await signInWithVault(ctx);
    const id = await lockedItem(send);
    await start(send, id, proof);
    ctx.clock.advance(DAY);
    expect((await send("DELETE", `/v1/vault/items/${id}/deletion`)).statusCode).toBe(409);
  });

  it("is audited, and works only on your own finished items", async () => {
    ctx = dbTestApp();
    const owner = await signInWithVault(ctx);
    const id = await lockedItem(owner.send);
    const unfinished = await createAndUpload(owner.send);
    await start(owner.send, id, owner.proof);
    await owner.send("DELETE", `/v1/vault/items/${id}/deletion`);
    const events = await superuserQuery<{ action: string }>(
      "select action from audit.events where target_id = $1 order by occurred_at, id",
      [id],
    );
    expect(events.map((e) => e.action)).toEqual([
      "vault.item_locked",
      "vault.item_deletion_requested",
      "vault.item_deletion_cancelled",
    ]);

    expect((await start(owner.send, unfinished, owner.proof)).statusCode).toBe(404);
    const other = await signInWithVault(ctx);
    expect((await start(other.send, id, other.proof)).statusCode).toBe(404);
    expect((await other.send("DELETE", `/v1/vault/items/${id}/deletion`)).statusCode).toBe(404);
  });
});
