import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock, memoryObjectStore } from "@wfi/server";
import { randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cleanup } from "./cleanup";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-03-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const ahead = (ms: number) => new Date(now.getTime() + ms);

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let admin: pg.Client;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  admin = await connectAs(urls.superuser);
}, 180_000);

afterAll(async () => {
  await admin?.end();
  await stop?.();
});

async function addSession(userId: string, lastSeenAt: Date, expiresAt: Date) {
  const id = randomUUID();
  await admin.query(
    `insert into account.sessions (id, token_hash, user_id, created_at, last_seen_at, expires_at, recent_auth_at, device_label)
     values ($1, $2, $3, $4, $4, $5, $4, 'x')`,
    [id, randomBytes(32), userId, lastSeenAt, expiresAt],
  );
  return id;
}

async function addLink(expiresAt: Date) {
  const hash = randomBytes(32);
  await admin.query(
    "insert into account.sign_in_tokens (token_hash, email, expires_at) values ($1, 'a@example.com', $2)",
    [hash, expiresAt],
  );
  return hash;
}

async function addUpload(userId: string, uploadExpiresAt: Date) {
  const item = { id: randomUUID(), storageKey: randomUUID() };
  await admin.query(
    `insert into vault.items (id, user_id, status, size_bytes, storage_key, upload_expires_at)
     values ($1, $2, 'uploading', 10, $3, $4)`,
    [item.id, userId, item.storageKey, uploadExpiresAt],
  );
  return item;
}

const storage = memoryObjectStore();
const logger = createLogger(
  { level: "info", name: "test" },
  new Writable({ write: (_c, _e, d) => d() }),
);

function runCleanup(db: ReturnType<typeof createDatabase>["db"]) {
  return cleanup.run([], {
    db,
    logger,
    storage,
    mailer: { send: async () => {} },
    clock: fixedClock(now),
    config: {
      sessionIdleDays: 7,
      appOrigin: "http://localhost:5173",
      noteOpenedDays: 1,
      noteUnopenedDays: 30,
      opsEmail: null,
      reviewerEmails: [],
      drandDownMinutes: 15,
      drandMaxLagRounds: 20,
      drandReleaseHours: 24,
      emergencyAlertHours: 12,
    },
  });
}

describe("cleanup job", () => {
  it("removes expired and idle sessions and expired sign-in links, keeping the rest", async () => {
    const userId = randomUUID();
    await admin.query("insert into account.users (id, email) values ($1, $2)", [
      userId,
      `${userId}@example.com`,
    ]);
    const live = await addSession(userId, ago(DAY), ahead(10 * DAY));
    const expired = await addSession(userId, ago(DAY), ago(1));
    const idle = await addSession(userId, ago(8 * DAY), ahead(10 * DAY));
    const freshLink = await addLink(ahead(60_000));
    const oldLink = await addLink(ago(1));

    const database = createDatabase({ url: urls.worker });
    await runCleanup(database.db);
    await database.close();

    const sessions = (
      await admin.query("select id from account.sessions where user_id = $1", [userId])
    ).rows.map((r) => r.id);
    expect(sessions).toEqual([live]);
    expect(sessions).not.toContain(expired);
    expect(sessions).not.toContain(idle);
    const links = (await admin.query("select token_hash from account.sign_in_tokens")).rows.map(
      (r) => r.token_hash.toString("hex"),
    );
    expect(links).toContain(freshLink.toString("hex"));
    expect(links).not.toContain(oldLink.toString("hex"));
  });

  it("removes uploads that were never finished, file first, and keeps the rest", async () => {
    const userId = randomUUID();
    await admin.query("insert into account.users (id, email) values ($1, $2)", [
      userId,
      `${userId}@example.com`,
    ]);
    const stale = await addUpload(userId, ago(1));
    const fresh = await addUpload(userId, ahead(60_000));
    for (const item of [stale, fresh]) storage.objects.set(item.storageKey, new Uint8Array(10));
    storage.objects.set("unrelated", new Uint8Array(1));

    const database = createDatabase({ url: urls.worker });
    await runCleanup(database.db);
    await database.close();

    const left = (
      await admin.query("select id from vault.items where user_id = $1", [userId])
    ).rows.map((r) => r.id);
    expect(left).toEqual([fresh.id]);
    expect([...storage.objects.keys()].sort()).toEqual([fresh.storageKey, "unrelated"].sort());
  });

  it("runs every hour", () => {
    expect(cleanup.cron).toBe("0 * * * *");
  });
});
