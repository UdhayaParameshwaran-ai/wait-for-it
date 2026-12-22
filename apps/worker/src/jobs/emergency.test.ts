import { decryptFromEscrow, encryptForEscrow } from "@wfi/crypto";
import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock, memoryObjectStore } from "@wfi/server";
import { randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localEscrowKeys } from "../escrow-keys";
import { processDeletions } from "./process-deletions";
import { purgeEmergencyReasons } from "./purge-emergency-reasons";
import { releaseEmergency } from "./release-emergency";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const now = new Date("2027-06-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let admin: pg.Client;
let publicKey: CryptoKey;
let keys: ReturnType<typeof localEscrowKeys>;
const sent: { to: string; subject: string; text: string }[] = [];
const logged: string[] = [];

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
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString(
    "base64",
  );
  keys = localEscrowKeys({ k1: pkcs8 });
}, 180_000);

afterAll(async () => {
  await admin?.end();
  await stop?.();
});

async function run(job: JobDefinition, escrowKeys: typeof keys | null = keys) {
  const database = createDatabase({ url: urls.worker });
  const logger = createLogger(
    { level: "info", name: "test" },
    new Writable({
      write(chunk, _e, done) {
        logged.push(String(chunk));
        done();
      },
    }),
  );
  try {
    await job.run([], {
      db: database.db,
      logger,
      clock: fixedClock(now),
      storage: memoryObjectStore(),
      mailer: { send: async (m) => void sent.push(m) },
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

/** A locked item with a real escrow copy of its time share, and an emergency request in the given state. */
async function addRequest(
  opts: {
    status?: string;
    releaseAt?: Date | null;
    itemStatus?: string;
    decidedAt?: Date | null;
    updatedAt?: Date;
    corruptShare?: boolean;
  } = {},
) {
  const userId = randomUUID();
  const reviewerId = randomUUID();
  const email = `${userId}@example.com`;
  await admin.query("insert into account.users (id, email) values ($1, $2), ($3, $4)", [
    userId,
    email,
    reviewerId,
    `${reviewerId}@example.com`,
  ]);
  const lockId = randomUUID();
  const itemId = randomUUID();
  const timeShare = randomBytes(32);
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 5, $2, $3)`,
    [lockId, new Date(now.getTime() + 30 * DAY), ago(DAY)],
  );
  const share = opts.corruptShare
    ? randomBytes(120)
    : await encryptForEscrow(publicKey, timeShare, itemId);
  await admin.query(
    "insert into escrow.shares (lock_id, ciphertext, escrow_key_id) values ($1, $2, 'k1')",
    [lockId, share],
  );
  const blob = randomBytes(32);
  await admin.query(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, $3, $4, 10, $5, $6, $6, $6)`,
    [itemId, userId, opts.itemStatus ?? "locked", lockId, randomUUID(), blob],
  );
  const requestId = randomUUID();
  const status = opts.status ?? "approved";
  const decided = ["approved", "refused", "released"].includes(status);
  await admin.query(
    `insert into emergency.requests (id, item_id, status, reason_category, answer_due_at, decided_by, decided_at, release_at, created_at, updated_at)
     values ($1, $2, $3, 'medical', $4, $5, $6, $7, $8, $9)`,
    [
      requestId,
      itemId,
      status,
      ago(5 * DAY),
      decided ? reviewerId : null,
      opts.decidedAt === undefined ? (decided ? ago(4 * DAY) : null) : opts.decidedAt,
      opts.releaseAt === undefined
        ? ["approved", "released"].includes(status)
          ? ago(HOUR)
          : null
        : opts.releaseAt,
      ago(6 * DAY),
      opts.updatedAt ?? ago(4 * DAY),
    ],
  );
  await admin.query(
    "insert into emergency.messages (id, request_id, author, body, created_at) values ($1, $2, 'user', 'private reason', $3)",
    [randomUUID(), requestId, ago(6 * DAY)],
  );
  return { userId, email, lockId, itemId, requestId, timeShare };
}

const releases = async (lockId: string) =>
  (
    await admin.query(
      "select reason, emergency_request_id, time_share, released_at from escrow.releases where lock_id = $1",
      [lockId],
    )
  ).rows;
const statusOf = async (id: string) =>
  (await admin.query("select status from emergency.requests where id = $1", [id])).rows[0]?.status;

describe("localEscrowKeys", () => {
  it("decrypts a copy for its own item only", async () => {
    const t = randomBytes(32);
    const item = randomUUID();
    const blob = await encryptForEscrow(publicKey, t, item);
    expect(Buffer.from(await keys.decryptTimeShare("k1", blob, item))).toEqual(t);
    await expect(keys.decryptTimeShare("k1", blob, randomUUID())).rejects.toThrow();
    await expect(keys.decryptTimeShare("unknown", blob, item)).rejects.toThrow(/key/i);
    expect(decryptFromEscrow).toBeTypeOf("function");
  });
});

describe("release-emergency job", () => {
  it("releases an approved request once its waiting time is over: stores T, closes the request, tells the owner", async () => {
    const r = await addRequest();
    sent.length = 0;
    await run(releaseEmergency);
    const [release] = await releases(r.lockId);
    expect(release.reason).toBe("emergency");
    expect(release.emergency_request_id).toBe(r.requestId);
    expect(Buffer.from(release.time_share)).toEqual(r.timeShare);
    expect(release.released_at).toEqual(now);
    expect(await statusOf(r.requestId)).toBe("released");
    const events = (
      await admin.query("select action, actor_type from audit.events where target_id = $1", [
        r.requestId,
      ])
    ).rows;
    expect(events).toEqual([{ action: "emergency.released", actor_type: "system" }]);
    const mail = sent.filter((m) => m.to === r.email);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).not.toContain("private reason");
  });

  it("waits for the release time, and ignores requests that are not approved", async () => {
    const early = await addRequest({ releaseAt: new Date(now.getTime() + HOUR) });
    const inReview = await addRequest({ status: "in_review" });
    const refused = await addRequest({ status: "refused" });
    const cancelled = await addRequest({ status: "cancelled" });
    await run(releaseEmergency);
    for (const r of [early, inReview, refused, cancelled])
      expect(await releases(r.lockId)).toEqual([]);
    expect(await statusOf(early.requestId)).toBe("approved");
  });

  it("leaves an item that is being deleted alone", async () => {
    const r = await addRequest({ itemStatus: "deletion_pending" });
    await run(releaseEmergency);
    expect(await releases(r.lockId)).toEqual([]);
    expect(await statusOf(r.requestId)).toBe("approved");
  });

  it("keeps a request approved when its copy cannot be decrypted, and carries on with the others", async () => {
    const bad = await addRequest({ corruptShare: true });
    const good = await addRequest();
    logged.length = 0;
    await run(releaseEmergency);
    expect(await releases(bad.lockId)).toEqual([]);
    expect(await statusOf(bad.requestId)).toBe("approved");
    expect(await statusOf(good.requestId)).toBe("released");
    expect(logged.join("")).toContain("release failed");
  });

  it("does nothing, and says so, when no escrow key is configured", async () => {
    const r = await addRequest();
    logged.length = 0;
    await run(releaseEmergency, null);
    expect(await releases(r.lockId)).toEqual([]);
    expect(logged.join("")).toContain("escrow key");
  });

  it("can be run twice without a second release, and finishes a request whose release already exists", async () => {
    const r = await addRequest();
    await run(releaseEmergency);
    await run(releaseEmergency);
    expect(await releases(r.lockId)).toHaveLength(1);

    const half = await addRequest();
    await admin.query(
      "insert into escrow.releases (id, lock_id, reason, emergency_request_id, time_share, released_at) values ($1, $2, 'emergency', $3, $4, $5)",
      [randomUUID(), half.lockId, half.requestId, half.timeShare, ago(HOUR)],
    );
    await run(releaseEmergency);
    expect(await statusOf(half.requestId)).toBe("released");
    expect(await releases(half.lockId)).toHaveLength(1);
  });

  it("runs every minute", () => {
    expect(releaseEmergency.cron).toBe("* * * * *");
  });
});

describe("purge-emergency-reasons job", () => {
  const messages = async (id: string) =>
    (await admin.query("select 1 from emergency.messages where request_id = $1", [id])).rowCount;

  it("deletes reason text 90 days after the decision, but keeps the request itself", async () => {
    const old = await addRequest({ status: "refused", decidedAt: ago(91 * DAY) });
    const recent = await addRequest({ status: "refused", decidedAt: ago(89 * DAY) });
    await run(purgeEmergencyReasons);
    expect(await messages(old.requestId)).toBe(0);
    expect(await statusOf(old.requestId)).toBe("refused");
    expect(await messages(recent.requestId)).toBe(1);
  });

  it("covers requests that were withdrawn, by the day they ended, and never touches open ones", async () => {
    const withdrawn = await addRequest({
      status: "cancelled",
      decidedAt: null,
      updatedAt: ago(100 * DAY),
    });
    const open = await addRequest({
      status: "in_review",
      decidedAt: null,
      updatedAt: ago(100 * DAY),
    });
    await run(purgeEmergencyReasons);
    expect(await messages(withdrawn.requestId)).toBe(0);
    expect(await messages(open.requestId)).toBe(1);
  });
});

describe("deleting an item that had an emergency request", () => {
  it("removes the release and the request with it, so nothing blocks the deletion", async () => {
    const r = await addRequest({ status: "released" });
    await admin.query(
      "insert into escrow.releases (id, lock_id, reason, emergency_request_id, time_share, released_at) values ($1, $2, 'emergency', $3, $4, now())",
      [randomUUID(), r.lockId, r.requestId, r.timeShare],
    );
    await admin.query("update vault.items set status = 'deletion_pending' where id = $1", [
      r.itemId,
    ]);
    await admin.query(
      "insert into deletion.requests (id, target_type, target_id, requested_at, execute_at) values ($1, 'vault_item', $2, $3, $4)",
      [randomUUID(), r.itemId, ago(8 * DAY), ago(DAY)],
    );
    await run(processDeletions);
    const left = async (sql: string, id: string) => (await admin.query(sql, [id])).rowCount;
    expect(await left("select 1 from vault.items where id = $1", r.itemId)).toBe(0);
    expect(await left("select 1 from escrow.releases where lock_id = $1", r.lockId)).toBe(0);
    expect(await left("select 1 from emergency.requests where id = $1", r.requestId)).toBe(0);
    expect(await left("select 1 from emergency.messages where request_id = $1", r.requestId)).toBe(
      0,
    );
  });
});
