import { ErrorCode } from "@wfi/contracts";
import { quicknetRounds } from "@wfi/crypto";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { b64, dbTestApp, superuserQuery, testConfig, WEB_ORIGIN } from "../../test/helpers";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let ctx: ReturnType<typeof dbTestApp>;
afterEach(async () => {
  await ctx?.app.close();
});

const inDays = (days: number) => new Date(ctx.clock.now().getTime() + days * DAY);

/** What a sender's browser would send. */
function newNote(unlockAt = inDays(10)) {
  const deleteToken = randomBytes(32).toString("base64url");
  return {
    deleteToken,
    body: {
      id: randomUUID(),
      ciphertext: b64(120),
      deleteTokenHash: createHash("sha256")
        .update(Buffer.from(deleteToken, "base64url"))
        .digest("base64"),
      lock: {
        scheme: "drand-quicknet",
        round: quicknetRounds.roundAt(unlockAt),
        unlockAt: unlockAt.toISOString(),
        timeShareLocked:
          "-----BEGIN AGE ENCRYPTED FILE-----\nYWdl\n-----END AGE ENCRYPTED FILE-----",
      },
      escrow: { keyId: testConfig.escrow.keyId, timeShare: b64(262) },
    },
  };
}

/** Notes need no sign-in: a request with only our origin. */
const call = (method: "GET" | "POST", url: string, payload?: object) =>
  ctx.app.inject({ method, url, payload, headers: { origin: WEB_ORIGIN } });

async function created(unlockAt?: Date) {
  const note = newNote(unlockAt);
  const res = await call("POST", "/v1/notes", note.body);
  expect(res.statusCode, res.body).toBe(201);
  return { id: note.body.id, deleteToken: note.deleteToken, note };
}

describe("GET /v1/notes/options", () => {
  it("gives anyone the lock limits and the escrow public key, to lock a note in their browser", async () => {
    ctx = dbTestApp();
    const res = await call("GET", "/v1/notes/options");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      limits: { minLockDays: 1, maxLockDays: 3650 },
      escrow: testConfig.escrow,
    });
  });
});

describe("POST /v1/notes", () => {
  it("stores the note and its lock with no sign-in, and keeps a spare copy of the time share", async () => {
    ctx = dbTestApp();
    const { id, note } = await created();
    expect((await call("POST", "/v1/notes", note.body)).statusCode).toBe(409);

    const [row] = await superuserQuery<{
      status: string;
      opened_at: Date | null;
      shares: number;
      token: Buffer;
    }>(
      `select n.status, n.opened_at, n.delete_token_hash as token,
              (select count(*)::int from escrow.shares s where s.lock_id = n.lock_id) as shares
       from notes.notes n where n.id = $1`,
      [id],
    );
    expect(row).toMatchObject({ status: "active", opened_at: null, shares: 1 });
    expect(row!.token.toString("base64")).toBe(note.body.deleteTokenHash);
  });

  it("audits the creation without naming anybody", async () => {
    ctx = dbTestApp();
    const { id } = await created();
    const events = await superuserQuery(
      "select actor_type, actor_id, target_type, outcome from audit.events where target_id = $1",
      [id],
    );
    expect(events).toEqual([
      { actor_type: "anonymous", actor_id: null, target_type: "note", outcome: "success" },
    ]);
  });

  it("follows the same lock rules as the vault", async () => {
    ctx = dbTestApp();
    const send = (body: object) => call("POST", "/v1/notes", body);
    const base = newNote(inDays(10)).body;
    const soon = newNote(new Date(ctx.clock.now().getTime() + HOUR)).body;
    expect((await send(soon)).statusCode).toBe(400);
    expect((await send(newNote(inDays(3651)).body)).statusCode).toBe(400);
    expect(
      (await send({ ...base, lock: { ...base.lock, round: base.lock.round + 50 } })).statusCode,
    ).toBe(400);
    expect((await send({ ...base, escrow: { ...base.escrow, keyId: "retired" } })).statusCode).toBe(
      400,
    );
  });

  it("refuses a message bigger than the configured limit, and unknown fields", async () => {
    ctx = dbTestApp({ config: { notes: { ...testConfig.notes, maxBytes: 1000 } } });
    const note = newNote().body;
    expect((await call("POST", "/v1/notes", { ...note, ciphertext: b64(1001) })).statusCode).toBe(
      400,
    );
    expect((await call("POST", "/v1/notes", { ...note, ciphertext: b64(1000) })).statusCode).toBe(
      201,
    );
    expect((await call("POST", "/v1/notes", { ...newNote().body, extra: 1 })).statusCode).toBe(400);
  });

  it("limits how many a single address can create", async () => {
    ctx = dbTestApp({ config: { notes: { ...testConfig.notes, createsPerHour: 3 } } });
    const codes = [];
    for (let i = 0; i < 5; i++)
      codes.push((await call("POST", "/v1/notes", newNote().body)).statusCode);
    expect(codes).toEqual([201, 201, 201, 429, 429]);
  });

  it("refuses a request that did not come from our own web app", async () => {
    ctx = dbTestApp();
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/notes",
      payload: newNote().body,
      headers: { origin: "https://evil.example" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("GET /v1/notes/:id", () => {
  it("shows only a countdown before the reveal: no content, and it does not count as opening", async () => {
    ctx = dbTestApp();
    const { id, note } = await created(inDays(10));
    const res = await call("GET", `/v1/notes/${id}`);
    expect(res.json()).toEqual({
      state: "locked",
      unlockAt: quicknetRounds.timeOfRound(note.body.lock.round).toISOString(),
    });
    expect(res.body).not.toContain(note.body.ciphertext);
    const [row] = await superuserQuery<{ opened_at: Date | null }>(
      "select opened_at from notes.notes where id = $1",
      [id],
    );
    expect(row!.opened_at).toBeNull();
  });

  it("gives the content on the reveal, starts the one-day clock once, and says when it disappears", async () => {
    ctx = dbTestApp();
    const { id, note } = await created(inDays(10));
    ctx.clock.advance(10 * DAY + 10_000);
    const first = (await call("GET", `/v1/notes/${id}`)).json();
    expect(first).toMatchObject({
      state: "open",
      ciphertext: note.body.ciphertext,
      timeShare: {
        scheme: "drand-quicknet",
        round: note.body.lock.round,
        locked: note.body.lock.timeShareLocked,
      },
      releasedTimeShare: null,
    });
    expect(new Date(first.expiresAt).getTime() - new Date(first.openedAt).getTime()).toBe(DAY);

    ctx.clock.advance(5 * HOUR);
    const again = (await call("GET", `/v1/notes/${id}`)).json();
    expect(again.openedAt).toBe(first.openedAt);
    expect(again.expiresAt).toBe(first.expiresAt);
  });

  it("includes the time share after an outage release, but only once the note is open", async () => {
    ctx = dbTestApp();
    const { id } = await created(inDays(10));
    const t = randomBytes(32);
    await superuserQuery(
      `insert into escrow.releases (id, lock_id, reason, time_share, released_at)
       select $1, lock_id, 'drand_unavailable', $2, now() from notes.notes where id = $3`,
      [randomUUID(), t, id],
    );
    expect(Object.keys((await call("GET", `/v1/notes/${id}`)).json()).sort()).toEqual([
      "state",
      "unlockAt",
    ]);
    ctx.clock.advance(10 * DAY + 10_000);
    expect((await call("GET", `/v1/notes/${id}`)).json().releasedTimeShare).toBe(
      t.toString("base64"),
    );
  });

  it("is gone one day after it was first opened, and 30 days after the reveal if never opened", async () => {
    ctx = dbTestApp();
    const opened = await created(inDays(2));
    const neglected = await created(inDays(2));
    ctx.clock.advance(2 * DAY + 10_000);
    await call("GET", `/v1/notes/${opened.id}`);
    ctx.clock.advance(DAY - 1000);
    expect((await call("GET", `/v1/notes/${opened.id}`)).statusCode).toBe(200);
    ctx.clock.advance(2000);
    const gone = await call("GET", `/v1/notes/${opened.id}`);
    expect(gone.statusCode).toBe(404);
    expect(gone.json().code).toBe(ErrorCode.NotFound);

    ctx.clock.advance(29 * DAY);
    expect((await call("GET", `/v1/notes/${neglected.id}`)).statusCode).toBe(404);
  });

  it("answers 404 for a note that does not exist, the same as one that is gone", async () => {
    ctx = dbTestApp();
    expect((await call("GET", `/v1/notes/${randomUUID()}`)).statusCode).toBe(404);
    expect((await call("GET", "/v1/notes/not-an-id")).statusCode).toBe(400);
  });
});

describe("the sender's delete link", () => {
  it("rejects the wrong token everywhere and reveals nothing", async () => {
    ctx = dbTestApp();
    const { id } = await created();
    const wrong = { deleteToken: randomBytes(32).toString("base64url") };
    for (const url of [
      `/v1/notes/${id}/manage`,
      `/v1/notes/${id}/deletion`,
      `/v1/notes/${id}/deletion/cancel`,
    ]) {
      const res = await call("POST", url, wrong);
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe(ErrorCode.Forbidden);
    }
    expect((await call("POST", `/v1/notes/${randomUUID()}/manage`, wrong)).statusCode).toBe(403);
  });

  it("shows the sender the state of their note", async () => {
    ctx = dbTestApp();
    const { id, deleteToken } = await created(inDays(4));
    const unlockAt = quicknetRounds.timeOfRound(quicknetRounds.roundAt(inDays(4))).toISOString();
    expect((await call("POST", `/v1/notes/${id}/manage`, { deleteToken })).json()).toEqual({
      unlockAt,
      openedAt: null,
      expiresAt: null,
      deletion: null,
    });
  });

  it("starts a 7-day deletion that closes the note straight away, and says when it will happen", async () => {
    ctx = dbTestApp();
    const { id, deleteToken } = await created(inDays(4));
    const started = ctx.clock.now();
    const res = await call("POST", `/v1/notes/${id}/deletion`, { deleteToken });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ executeAt: new Date(started.getTime() + 7 * DAY).toISOString() });

    expect((await call("GET", `/v1/notes/${id}`)).json()).toEqual({ state: "closed" });
    // Even once the reveal date arrives, a note waiting to be deleted stays closed.
    ctx.clock.advance(5 * DAY);
    expect((await call("GET", `/v1/notes/${id}`)).json()).toEqual({ state: "closed" });
    const [row] = await superuserQuery<{ opened_at: Date | null }>(
      "select opened_at from notes.notes where id = $1",
      [id],
    );
    expect(row!.opened_at).toBeNull();

    // Asking again does not restart the wait.
    expect((await call("POST", `/v1/notes/${id}/deletion`, { deleteToken })).json().executeAt).toBe(
      res.json().executeAt,
    );
    expect((await call("POST", `/v1/notes/${id}/manage`, { deleteToken })).json().deletion).toEqual(
      res.json(),
    );
  });

  it("can cancel the deletion during the wait, and the note works again", async () => {
    ctx = dbTestApp();
    const { id, deleteToken } = await created(inDays(4));
    await call("POST", `/v1/notes/${id}/deletion`, { deleteToken });
    expect(
      (await call("POST", `/v1/notes/${id}/deletion/cancel`, { deleteToken })).statusCode,
    ).toBe(204);
    expect((await call("GET", `/v1/notes/${id}`)).json().state).toBe("locked");
    expect(
      (await call("POST", `/v1/notes/${id}/manage`, { deleteToken })).json().deletion,
    ).toBeNull();
    // Nothing left to cancel.
    expect(
      (await call("POST", `/v1/notes/${id}/deletion/cancel`, { deleteToken })).statusCode,
    ).toBe(409);
    // And it can be deleted again later.
    expect((await call("POST", `/v1/notes/${id}/deletion`, { deleteToken })).statusCode).toBe(200);
  });

  it("cannot cancel once the wait is over: the worker owns it from then on", async () => {
    ctx = dbTestApp({ config: { notes: { ...testConfig.notes, deletionWaitDays: 1 } } });
    const { id, deleteToken } = await created(inDays(4));
    await call("POST", `/v1/notes/${id}/deletion`, { deleteToken });
    ctx.clock.advance(DAY);
    expect(
      (await call("POST", `/v1/notes/${id}/deletion/cancel`, { deleteToken })).statusCode,
    ).toBe(409);
  });

  it("is audited as anonymous, and limited like password guesses", async () => {
    ctx = dbTestApp();
    const { id, deleteToken } = await created(inDays(4));
    await call("POST", `/v1/notes/${id}/deletion`, { deleteToken });
    await call("POST", `/v1/notes/${id}/deletion/cancel`, { deleteToken });
    const events = await superuserQuery<{ action: string; actor_type: string }>(
      "select action, actor_type from audit.events where target_id = $1 order by occurred_at, id",
      [id],
    );
    expect(events.map((e) => e.action)).toEqual([
      "note.created",
      "note.deletion_requested",
      "note.deletion_cancelled",
    ]);
    expect(new Set(events.map((e) => e.actor_type))).toEqual(new Set(["anonymous"]));

    let last = 0;
    for (let i = 0; i < 25; i++) {
      last = (
        await call("POST", `/v1/notes/${id}/manage`, {
          deleteToken: randomBytes(32).toString("base64url"),
        })
      ).statusCode;
    }
    expect(last).toBe(429);
  });
});
