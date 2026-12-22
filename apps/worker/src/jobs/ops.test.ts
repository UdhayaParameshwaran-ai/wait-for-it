import { quicknetRounds } from "@wfi/crypto";
import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock, memoryObjectStore } from "@wfi/server";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Drand } from "../drand";
import { raiseAlert, resolveAlert } from "../alerts";
import { checkDrand } from "./check-drand";
import { checkOverdueEmergency } from "./check-overdue-emergency";
import type { JobContext, JobDefinition } from "./types";
import { runJob } from "../worker";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const start = new Date("2027-06-01T12:00:00Z");
const OPS = "ops@example.com";
const REVIEWER = "reviewer@example.com";

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let admin: pg.Client;
let now = start;
const sent: { to: string; subject: string; text: string }[] = [];

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  admin = await connectAs(urls.superuser);
}, 180_000);

afterAll(async () => {
  await admin?.end();
  await stop?.();
});

async function withContext<T>(
  fn: (ctx: JobContext) => Promise<T>,
  opts: { drand?: Drand; opsEmail?: string | null } = {},
) {
  const database = createDatabase({ url: urls.worker });
  const logger = createLogger(
    { level: "info", name: "test" },
    new Writable({ write: (_c, _e, d) => d() }),
  );
  try {
    return await fn({
      db: database.db,
      logger,
      clock: fixedClock(now),
      storage: memoryObjectStore(),
      mailer: { send: async (m) => void sent.push(m) },
      ...(opts.drand ? { drand: opts.drand } : {}),
      config: {
        sessionIdleDays: 7,
        appOrigin: "http://app.test",
        noteOpenedDays: 1,
        noteUnopenedDays: 30,
        opsEmail: opts.opsEmail === undefined ? OPS : opts.opsEmail,
        reviewerEmails: [REVIEWER],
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

const run = (job: JobDefinition, opts?: Parameters<typeof withContext>[1]) =>
  withContext((ctx) => job.run([], ctx), opts);

const alertRow = async (key: string) =>
  (await admin.query("select raised_at, resolved_at from ops.alerts where key = $1", [key]))
    .rows[0];
const mailTo = (to: string, since: number) => sent.slice(since).filter((m) => m.to === to);

describe("alerts", () => {
  it("raises a problem once, however many times it is seen, and says when it is over", async () => {
    const key = `test-${randomUUID()}`;
    const before = sent.length;
    expect(await withContext((c) => raiseAlert(c, key, "Something broke", "details"))).toBe(true);
    expect(await withContext((c) => raiseAlert(c, key, "Something broke", "details"))).toBe(false);
    expect(mailTo(OPS, before)).toHaveLength(1);

    expect(await withContext((c) => resolveAlert(c, key, "Fixed"))).toBe(true);
    expect(await withContext((c) => resolveAlert(c, key, "Fixed"))).toBe(false);
    expect(mailTo(OPS, before)).toHaveLength(2);
    expect((await alertRow(key)).resolved_at).toEqual(now);

    // If it comes back, it is a new alert.
    expect(await withContext((c) => raiseAlert(c, key, "Something broke", "again"))).toBe(true);
    expect(mailTo(OPS, before)).toHaveLength(3);
  });

  it("still records the problem when nobody is set to be emailed", async () => {
    const key = `test-${randomUUID()}`;
    const before = sent.length;
    await withContext((c) => raiseAlert(c, key, "Quiet", "x"), { opsEmail: null });
    expect(sent.length).toBe(before);
    expect((await alertRow(key)).resolved_at).toBeNull();
  });
});

function drandAt(lagRounds: number | "down"): Drand {
  return {
    latestRound: async () => {
      if (lagRounds === "down") throw new Error("all relays failed");
      return quicknetRounds.roundAt(now) - lagRounds;
    },
  };
}

describe("check-drand job", () => {
  it("records a healthy check and raises nothing", async () => {
    await admin.query("delete from ops.checks");
    await run(checkDrand, { drand: drandAt(0) });
    const rows = (await admin.query("select ok from ops.checks where name = 'drand'")).rows;
    expect(rows).toEqual([{ ok: true }]);
    expect(await alertRow("drand_down")).toBeUndefined();
  });

  it("does not alert on one failure, or when the worker has only just started watching", async () => {
    await admin.query("delete from ops.checks");
    await run(checkDrand, { drand: drandAt("down") });
    expect(await alertRow("drand_down")).toBeUndefined();
  });

  it("alerts once when drand has been unreachable for 15 minutes, then says when it is back", async () => {
    await admin.query("delete from ops.checks");
    const before = sent.length;
    for (let i = 0; i <= 16; i++) {
      await run(checkDrand, { drand: drandAt("down") });
      now = new Date(now.getTime() + MIN);
    }
    expect((await alertRow("drand_down")).resolved_at).toBeNull();
    expect(mailTo(OPS, before)).toHaveLength(1);
    expect(mailTo(OPS, before)[0]!.subject).toMatch(/drand/i);

    await run(checkDrand, { drand: drandAt(0) });
    expect((await alertRow("drand_down")).resolved_at).toEqual(now);
    expect(mailTo(OPS, before)).toHaveLength(2);
  });

  it("treats a beacon far behind the clock as a failure", async () => {
    await admin.query("delete from ops.checks");
    await run(checkDrand, { drand: drandAt(500) });
    expect((await admin.query("select ok, detail from ops.checks")).rows[0]).toMatchObject({
      ok: false,
    });
  });

  it("forgets checks older than a week", async () => {
    await admin.query("delete from ops.checks");
    await admin.query(
      "insert into ops.checks (id, name, ok, checked_at) values ($1, 'drand', true, $2)",
      [randomUUID(), new Date(now.getTime() - 8 * 24 * HOUR)],
    );
    await run(checkDrand, { drand: drandAt(0) });
    expect((await admin.query("select 1 from ops.checks")).rowCount).toBe(1);
  });
});

async function emergencyWaiting(createdAgo: number, status = "submitted") {
  const userId = randomUUID();
  await admin.query("insert into account.users (id, email) values ($1, $2), ($3, $4)", [
    userId,
    `${userId}@example.com`,
    userId.replace(/^./, "f"),
    `f${userId}@example.com`,
  ]);
  const lockId = randomUUID();
  const itemId = randomUUID();
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 5, $2, $3)`,
    [lockId, new Date(now.getTime() + 30 * 24 * HOUR), now],
  );
  await admin.query(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, 'locked', $3, 10, $4, $5, $5, $5)`,
    [itemId, userId, lockId, randomUUID(), Buffer.alloc(32, 1)],
  );
  const id = randomUUID();
  const created = new Date(now.getTime() - createdAgo);
  const decided = status === "refused";
  await admin.query(
    `insert into emergency.requests (id, item_id, status, reason_category, answer_due_at, decided_by, decided_at, created_at, updated_at)
     values ($1, $2, $3, 'medical', $4, $5, $6, $7, $7)`,
    [
      id,
      itemId,
      status,
      new Date(created.getTime() + 24 * HOUR),
      decided ? userId : null,
      decided ? now : null,
      created,
    ],
  );
  return id;
}

describe("check-overdue-emergency job", () => {
  it("warns the reviewers and ops once when a request has waited 12 hours, before the one-day promise is broken", async () => {
    const fresh = await emergencyWaiting(2 * HOUR);
    const waiting = await emergencyWaiting(13 * HOUR);
    const before = sent.length;
    await run(checkOverdueEmergency);
    await run(checkOverdueEmergency);
    expect(await alertRow(`emergency_overdue:${fresh}`)).toBeUndefined();
    expect((await alertRow(`emergency_overdue:${waiting}`)).resolved_at).toBeNull();
    expect(mailTo(REVIEWER, before)).toHaveLength(1);
    expect(mailTo(OPS, before)).toHaveLength(1);
    // Never the reason text: only that something is waiting.
    expect(mailTo(REVIEWER, before)[0]!.text).toContain("http://app.test/review");
  });

  it("stands down once the request is answered", async () => {
    const id = await emergencyWaiting(13 * HOUR);
    await run(checkOverdueEmergency);
    await admin.query(
      "update emergency.requests set status = 'refused', decided_by = (select user_id from vault.items where id = item_id), decided_at = now() where id = $1",
      [id],
    );
    await run(checkOverdueEmergency);
    expect((await alertRow(`emergency_overdue:${id}`)).resolved_at).toEqual(now);
  });
});

describe("runJob", () => {
  const failing: JobDefinition = {
    name: "unlock-notice",
    run: async () => {
      throw new Error("boom");
    },
  };
  const working: JobDefinition = { name: "unlock-notice", run: async () => {} };

  it("raises an alert when a job fails and still lets the failure through, then clears it on success", async () => {
    const before = sent.length;
    await expect(withContext((c) => runJob(failing, [], c))).rejects.toThrow("boom");
    expect((await alertRow("job_failed:unlock-notice")).resolved_at).toBeNull();
    // Failing again (a retry) does not email again.
    await expect(withContext((c) => runJob(failing, [], c))).rejects.toThrow("boom");
    expect(mailTo(OPS, before)).toHaveLength(1);
    expect(mailTo(OPS, before)[0]!.text).not.toContain("boom");

    await withContext((c) => runJob(working, [], c));
    expect((await alertRow("job_failed:unlock-notice")).resolved_at).toEqual(now);
  });
});
