import { encryptForEscrow } from "@wfi/crypto";
import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock, memoryObjectStore } from "@wfi/server";
import { randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { localEscrowKeys } from "../escrow-keys";
import { expireNotes } from "./expire-notes";
import { processDeletions } from "./process-deletions";
import { releaseOutage } from "./release-outage";
import type { JobDefinition } from "./types";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = new Date("2027-06-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let admin: pg.Client;
let publicKey: CryptoKey;
let keys: ReturnType<typeof localEscrowKeys>;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  admin = await connectAs(urls.superuser);
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
  publicKey = pair.publicKey;
  keys = localEscrowKeys({
    k1: Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64"),
  });
}, 180_000);

afterAll(async () => {
  await admin?.end();
  await stop?.();
});

beforeEach(async () => {
  await admin.query("delete from ops.alerts");
  await admin.query("delete from ops.checks");
  // Each test starts with nothing waiting, so a broken copy in one cannot fail another.
  await admin.query("delete from vault.items");
  await admin.query("delete from notes.notes");
});

async function run(job: JobDefinition, escrowKeys: typeof keys | null = keys) {
  const database = createDatabase({ url: urls.worker });
  try {
    await job.run([], {
      db: database.db,
      logger: createLogger(
        { level: "info", name: "test" },
        new Writable({ write: (_c, _e, d) => d() }),
      ),
      clock: fixedClock(now),
      storage: memoryObjectStore(),
      mailer: { send: async () => {} },
      config: {
        sessionIdleDays: 7,
        appOrigin: "http://app.test",
        noteOpenedDays: 1,
        noteUnopenedDays: 30,
        opsEmail: null,
        reviewerEmails: [],
        drandDownMinutes: 15,
        drandMaxLagRounds: 20,
        drandReleaseHours: 24,
        emergencyAlertHours: 12,
      },
      ...(escrowKeys ? { escrowKeys } : {}),
    });
  } finally {
    await database.close();
  }
}

/** What check-drand leaves behind: an open (or closed) alert, and its newest check. */
async function outage(
  opts: { since?: Date; resolvedAt?: Date | null; lastCheck?: Date; lastOk?: boolean } = {},
) {
  await admin.query(
    "insert into ops.alerts (key, raised_at, resolved_at, detail) values ('drand_down', $1, $2, 'x')",
    [opts.since ?? ago(25 * HOUR), opts.resolvedAt ?? null],
  );
  await admin.query(
    "insert into ops.checks (id, name, ok, checked_at) values ($1, 'drand', $2, $3)",
    [randomUUID(), opts.lastOk ?? false, opts.lastCheck ?? ago(60_000)],
  );
}

async function addLock(boundTo: string, unlockAt: Date, corrupt = false) {
  const lockId = randomUUID();
  const timeShare = randomBytes(32);
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 5, $2, $3)`,
    [lockId, unlockAt, new Date(unlockAt.getTime() - 10 * DAY)],
  );
  await admin.query(
    "insert into escrow.shares (lock_id, ciphertext, escrow_key_id) values ($1, $2, 'k1')",
    [lockId, corrupt ? randomBytes(120) : await encryptForEscrow(publicKey, timeShare, boundTo)],
  );
  return { lockId, timeShare };
}

async function addItem(opts: { unlockAt?: Date; status?: string; corrupt?: boolean } = {}) {
  const id = randomUUID();
  const userId = randomUUID();
  await admin.query("insert into account.users (id, email) values ($1, $2)", [
    userId,
    `${userId}@example.com`,
  ]);
  const lock = await addLock(id, opts.unlockAt ?? ago(25 * HOUR), opts.corrupt);
  const blob = randomBytes(32);
  await admin.query(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, $3, $4, 10, $5, $6, $6, $6)`,
    [id, userId, opts.status ?? "locked", lock.lockId, randomUUID(), blob],
  );
  return { id, ...lock };
}

async function addNote(opts: { unlockAt?: Date; status?: string; openedAt?: Date } = {}) {
  const id = randomUUID();
  const lock = await addLock(id, opts.unlockAt ?? ago(25 * HOUR));
  await admin.query(
    `insert into notes.notes (id, status, lock_id, ciphertext, delete_token_hash, opened_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      id,
      opts.status ?? "active",
      lock.lockId,
      randomBytes(50),
      randomBytes(32),
      opts.openedAt ?? null,
    ],
  );
  return { id, ...lock };
}

const releases = async (lockId: string) =>
  (
    await admin.query(
      "select reason, emergency_request_id, time_share, released_at from escrow.releases where lock_id = $1",
      [lockId],
    )
  ).rows;
const noteRow = async (id: string) =>
  (await admin.query("select opened_at from notes.notes where id = $1", [id])).rows[0];

describe("release-outage job", () => {
  it("releases items and notes whose date passed, once drand has been down long enough", async () => {
    await outage();
    const item = await addItem();
    const note = await addNote();
    await run(releaseOutage);
    for (const locked of [item, note]) {
      const [release] = await releases(locked.lockId);
      expect(release).toMatchObject({
        reason: "drand_unavailable",
        emergency_request_id: null,
        released_at: now,
      });
      expect(Buffer.from(release.time_share)).toEqual(locked.timeShare);
      const events = (
        await admin.query("select action, actor_type from audit.events where target_id = $1", [
          locked.id,
        ])
      ).rows;
      expect(events).toEqual([{ action: "timelock.outage_released", actor_type: "system" }]);
    }
  });

  it("never releases before the date, nor within the grace period after it", async () => {
    await outage({ since: ago(90 * DAY) });
    const future = await addItem({ unlockAt: new Date(now.getTime() + 60_000) });
    const futureNote = await addNote({ unlockAt: new Date(now.getTime() + 60_000) });
    const recent = await addItem({ unlockAt: ago(23 * HOUR) });
    await run(releaseOutage);
    for (const locked of [future, futureNote, recent])
      expect(await releases(locked.lockId)).toEqual([]);
  });

  it.each([
    ["the outage is still short", { since: ago(23 * HOUR) }],
    ["drand came back", { resolvedAt: ago(HOUR) }],
    ["the newest check is healthy", { lastOk: true }],
    ["the checks themselves have stopped", { lastCheck: ago(HOUR) }],
  ])("does nothing when %s", async (_name, state) => {
    await outage(state);
    const item = await addItem();
    await run(releaseOutage);
    expect(await releases(item.lockId)).toEqual([]);
  });

  it("does nothing when there is no outage at all", async () => {
    const item = await addItem();
    await run(releaseOutage);
    expect(await releases(item.lockId)).toEqual([]);
  });

  it("leaves items and notes that are waiting to be deleted alone", async () => {
    await outage();
    const item = await addItem({ status: "deletion_pending" });
    const note = await addNote({ status: "deletion_pending" });
    await run(releaseOutage);
    expect(await releases(item.lockId)).toEqual([]);
    expect(await releases(note.lockId)).toEqual([]);
  });

  it("releases each one once; a broken copy raises an error but does not stop the rest", async () => {
    await outage();
    const broken = await addItem({ corrupt: true, unlockAt: ago(50 * DAY) });
    const good = await addItem();
    // Failing makes the job fail, so an alert goes out; the good one is released all the same.
    await expect(run(releaseOutage)).rejects.toThrow(/1 of 2/);
    await expect(run(releaseOutage)).rejects.toThrow(/1 of 1/);
    expect(await releases(broken.lockId)).toEqual([]);
    expect(await releases(good.lockId)).toHaveLength(1);
  });

  it("fails loudly when items are waiting but there is no escrow key", async () => {
    await outage();
    await addItem();
    await expect(run(releaseOutage, null)).rejects.toThrow(/escrow key/i);
  });

  it("gives a note its full day again if someone tried to open it during the outage", async () => {
    await outage();
    const tried = await addNote({ openedAt: ago(20 * HOUR) });
    const before = ago(27 * HOUR);
    const readBefore = await addNote({ unlockAt: ago(30 * HOUR), openedAt: before });
    await run(releaseOutage);
    expect((await noteRow(tried.id)).opened_at).toBeNull();
    expect((await noteRow(readBefore.id)).opened_at).toEqual(before);
  });
});

describe("notes during an outage", () => {
  it("are not expired while nobody could have opened them", async () => {
    await outage({ since: ago(HOUR) });
    const note = await addNote({ openedAt: ago(25 * HOUR) });
    await run(expireNotes);
    expect(await noteRow(note.id)).toBeDefined();

    await admin.query("update ops.alerts set resolved_at = $1", [now]);
    await run(expireNotes);
    expect(await noteRow(note.id)).toBeUndefined();
  });

  it("can still be expired and deleted after a release", async () => {
    await outage();
    const expired = await addNote({ unlockAt: ago(40 * DAY), openedAt: ago(2 * DAY) });
    const deleted = await addNote();
    await run(releaseOutage);
    expect(await releases(expired.lockId)).toHaveLength(1);

    await admin.query(
      `insert into deletion.requests (id, target_type, target_id, requested_at, execute_at)
       values ($1, 'note', $2, $3, $4)`,
      [randomUUID(), deleted.id, ago(8 * DAY), ago(DAY)],
    );
    await admin.query("update notes.notes set status = 'deletion_pending' where id = $1", [
      deleted.id,
    ]);
    await run(processDeletions);
    await run(expireNotes);
    for (const note of [expired, deleted]) {
      expect(await noteRow(note.id)).toBeUndefined();
      expect(await releases(note.lockId)).toEqual([]);
    }
  });
});
