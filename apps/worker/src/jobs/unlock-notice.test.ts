import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import {
  createDatabase,
  createLogger,
  fixedClock,
  memoryObjectStore,
  type MailMessage,
} from "@wfi/server";
import { randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unlockNotice } from "./unlock-notice";

const HOUR = 60 * 60 * 1000;
const now = new Date("2027-06-01T12:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms);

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

async function addUser() {
  const id = randomUUID();
  const email = `${id}@example.com`;
  await admin.query("insert into account.users (id, email) values ($1, $2)", [id, email]);
  return { id, email };
}

async function addItem(userId: string, unlockAt: Date, status = "locked") {
  const lockId = randomUUID();
  const itemId = randomUUID();
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 1, $2, $3)`,
    [lockId, unlockAt, new Date(unlockAt.getTime() - 100 * HOUR)],
  );
  const blob = randomBytes(32);
  await admin.query(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, $3, $4, 10, $5, $6, $6, $6)`,
    [itemId, userId, status, lockId, randomUUID(), blob],
  );
  return itemId;
}

const notified = async (itemId: string) =>
  (await admin.query("select unlock_notified_at from vault.items where id = $1", [itemId])).rows[0]
    .unlock_notified_at as Date | null;

async function run(
  send: (m: MailMessage) => Promise<void>,
  opts: { clockAt?: Date; opsEmail?: string } = {},
) {
  const database = createDatabase({ url: urls.worker });
  const logger = createLogger(
    { level: "info", name: "test" },
    new Writable({ write: (_c, _e, d) => d() }),
  );
  try {
    await unlockNotice.run([], {
      db: database.db,
      logger,
      clock: fixedClock(opts.clockAt ?? now),
      storage: memoryObjectStore(),
      mailer: { send },
      config: {
        sessionIdleDays: 7,
        appOrigin: "https://app.example",
        noteOpenedDays: 1,
        noteUnopenedDays: 30,
        opsEmail: opts.opsEmail ?? null,
        reviewerEmails: [],
        drandDownMinutes: 15,
        drandMaxLagRounds: 20,
        drandReleaseHours: 24,
        emergencyAlertHours: 12,
      },
    });
  } finally {
    await database.close();
  }
}

describe("unlock notice job", () => {
  it("emails once for each item that has opened, and never for one that has not", async () => {
    const user = await addUser();
    const due = await addItem(user.id, at(-HOUR));
    const later = await addItem(user.id, at(HOUR));
    const sent: MailMessage[] = [];

    await run(async (m) => void sent.push(m));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: user.email });
    expect(sent[0]!.text).toContain("https://app.example/vault");
    expect(await notified(due)).toEqual(now);
    expect(await notified(later)).toBeNull();

    await run(async (m) => void sent.push(m));
    expect(sent).toHaveLength(1);
  });

  it("says nothing about what was locked", async () => {
    const user = await addUser();
    await addItem(user.id, at(-HOUR));
    const sent: MailMessage[] = [];
    await run(async (m) => void sent.push(m));
    const mine = sent.find((m) => m.to === user.email)!;
    expect(mine.subject).toBe("Something you locked is ready to open");
    expect(mine.text).not.toMatch(/title|password:|\.txt/i);
  });

  it("stays quiet for an item waiting to be deleted", async () => {
    const user = await addUser();
    const item = await addItem(user.id, at(-HOUR), "deletion_pending");
    const sent: MailMessage[] = [];
    await run(async (m) => void sent.push(m));
    expect(sent.find((m) => m.to === user.email)).toBeUndefined();
    expect(await notified(item)).toBeNull();
  });

  it("tries again next time when sending fails", async () => {
    const user = await addUser();
    const item = await addItem(user.id, at(-HOUR));
    await run(async () => {
      throw new Error("mail server down");
    });
    expect(await notified(item)).toBeNull();
    const sent: MailMessage[] = [];
    await run(async (m) => void sent.push(m));
    expect(sent.filter((m) => m.to === user.email)).toHaveLength(1);
    expect(await notified(item)).toEqual(now);
  });

  it("alerts once when an email has been failing for half an hour, and says when it is over", async () => {
    await run(async () => {}); // clears what earlier tests left waiting
    const user = await addUser();
    await addItem(user.id, at(0));
    const OPS = "ops@example.com";
    const toOps: MailMessage[] = [];
    const broken = async (m: MailMessage) => {
      if (m.to === OPS) return void toOps.push(m);
      throw new Error("mail server down");
    };
    const minutes = (n: number) => ({ clockAt: at(n * 60_000), opsEmail: OPS });

    await run(broken, minutes(29));
    expect(toOps).toHaveLength(0);
    await run(broken, minutes(30));
    await run(broken, minutes(31));
    expect(toOps).toHaveLength(1);
    expect(toOps[0]!.text).not.toContain(user.email);

    const sent: MailMessage[] = [];
    await run(async (m) => void sent.push(m), minutes(32));
    expect(sent.map((m) => m.to).sort()).toEqual([OPS, user.email].sort());
    expect(sent.find((m) => m.to === OPS)!.subject).toContain("Resolved");
  });

  it("runs every minute", () => {
    expect(unlockNotice.cron).toBe("* * * * *");
  });
});
