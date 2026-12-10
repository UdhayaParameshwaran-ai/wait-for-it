import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock } from "@wfi/server";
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
    const logger = createLogger(
      { level: "info", name: "test" },
      new Writable({ write: (_c, _e, d) => d() }),
    );
    await cleanup.run([], {
      db: database.db,
      logger,
      clock: fixedClock(now),
      config: { sessionIdleDays: 7 },
    });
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

  it("runs every hour", () => {
    expect(cleanup.cron).toBe("0 * * * *");
  });
});
