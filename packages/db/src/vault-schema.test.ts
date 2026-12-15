import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectAs, startTestDatabase, type DatabaseUrls } from "./testing";

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let api: pg.Client;
let worker: pg.Client;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  api = await connectAs(urls.api);
  worker = await connectAs(urls.worker);
});

afterAll(async () => {
  await Promise.all([api?.end(), worker?.end()]);
  await stop?.();
});

const DAY = 86_400_000;

async function insertUser() {
  const id = randomUUID();
  await api.query("insert into account.users (id, email) values ($1, $2)", [
    id,
    `${id}@example.com`,
  ]);
  return id;
}

async function insertUploading(userId: string, overrides: Record<string, unknown> = {}) {
  const row = {
    id: randomUUID(),
    size: 1234,
    storageKey: randomUUID(),
    expires: new Date(Date.now() + 3_600_000),
    ...overrides,
  };
  await api.query(
    `insert into vault.items (id, user_id, status, size_bytes, storage_key, upload_expires_at)
     values ($1, $2, 'uploading', $3, $4, $5)`,
    [row.id, userId, row.size, row.storageKey, row.expires],
  );
  return row.id;
}

async function insertLock(unlockAt = new Date(Date.now() + DAY)) {
  const id = randomUUID();
  await api.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at)
     values ($1, 1, 'armored', 'quicknet', 123456, $2)`,
    [id, unlockAt],
  );
  return id;
}

describe("vault.items", () => {
  it("needs an upload deadline while uploading and a lock once locked", async () => {
    const userId = await insertUser();
    await expect(insertUploading(userId, { expires: null })).rejects.toThrow(/check constraint/);
    const itemId = await insertUploading(userId);
    await expect(
      api.query("update vault.items set status = 'locked' where id = $1", [itemId]),
    ).rejects.toThrow(/check constraint/);
    const lockId = await insertLock();
    const lockOnly = () =>
      api.query("update vault.items set status = 'locked', lock_id = $2 where id = $1", [
        itemId,
        lockId,
      ]);
    await expect(lockOnly()).rejects.toThrow(/check constraint/);
    await api.query(
      `update vault.items set status = 'locked', lock_id = $2, upload_expires_at = null,
         encrypted_meta = $3, wrapped_user_share = $3, content_sha256 = $3 where id = $1`,
      [itemId, lockId, randomBytes(32)],
    );
  });

  it("refuses unknown statuses, empty files and reused storage paths", async () => {
    const userId = await insertUser();
    const itemId = await insertUploading(userId);
    await expect(
      api.query("update vault.items set status = 'open' where id = $1", [itemId]),
    ).rejects.toThrow(/check constraint/);
    await expect(insertUploading(userId, { size: 0 })).rejects.toThrow(/check constraint/);
    const storageKey = randomUUID();
    await insertUploading(userId, { storageKey });
    await expect(insertUploading(userId, { storageKey })).rejects.toThrow(/duplicate key/);
  });

  it("stops a user being deleted while they still have items", async () => {
    const userId = await insertUser();
    await insertUploading(userId);
    const migrator = await connectAs(urls.migrator);
    await expect(
      migrator.query("delete from account.users where id = $1", [userId]),
    ).rejects.toThrow(/foreign key/);
    await migrator.end();
  });

  it("lets the worker remove unfinished uploads, but not the api", async () => {
    const userId = await insertUser();
    const itemId = await insertUploading(userId);
    await expect(api.query("delete from vault.items where id = $1", [itemId])).rejects.toThrow(
      /permission denied/,
    );
    const { rowCount } = await worker.query("delete from vault.items where id = $1", [itemId]);
    expect(rowCount).toBe(1);
  });
});

describe("what the worker may touch for unlock notices", () => {
  it("reads only the id and email of users, and marks items as told but changes nothing else", async () => {
    const userId = await insertUser();
    const itemId = await insertUploading(userId);
    const { rows } = await worker.query("select id, email from account.users where id = $1", [
      userId,
    ]);
    expect(rows).toHaveLength(1);
    await expect(
      worker.query("select role from account.users where id = $1", [userId]),
    ).rejects.toThrow(/permission denied/);
    await worker.query("update vault.items set unlock_notified_at = now() where id = $1", [itemId]);
    await expect(
      worker.query("update vault.items set status = 'locked' where id = $1", [itemId]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      worker.query("update vault.items set size_bytes = 1 where id = $1", [itemId]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("timelock.locks", () => {
  it("must open after it was made", async () => {
    await expect(insertLock(new Date(Date.now() - DAY))).rejects.toThrow(/check constraint/);
  });

  it("cannot be changed by the api", async () => {
    const lockId = await insertLock();
    await expect(
      api.query("update timelock.locks set unlock_at = now() where id = $1", [lockId]),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("escrow.shares", () => {
  it("lets the api add a spare copy but never read one back", async () => {
    const lockId = await insertLock();
    await api.query(
      "insert into escrow.shares (lock_id, ciphertext, escrow_key_id) values ($1, $2, 'dev-1')",
      [lockId, randomBytes(256)],
    );
    await expect(api.query("select ciphertext from escrow.shares")).rejects.toThrow(
      /permission denied/,
    );
    const { rows } = await worker.query("select lock_id from escrow.shares where lock_id = $1", [
      lockId,
    ]);
    expect(rows).toHaveLength(1);
  });
});
