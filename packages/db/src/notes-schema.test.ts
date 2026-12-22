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

async function insertLock() {
  const id = randomUUID();
  await api.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at)
     values ($1, 1, 'armored', 'quicknet', 99, now() + interval '1 day')`,
    [id],
  );
  return id;
}

async function insertNote(
  overrides: { tokenHash?: Buffer; ciphertext?: Buffer; lockId?: string } = {},
) {
  const id = randomUUID();
  const lockId = overrides.lockId ?? (await insertLock());
  await api.query(
    `insert into notes.notes (id, status, lock_id, ciphertext, delete_token_hash)
     values ($1, 'active', $2, $3, $4)`,
    [id, lockId, overrides.ciphertext ?? randomBytes(100), overrides.tokenHash ?? randomBytes(32)],
  );
  return { id, lockId };
}

describe("notes.notes", () => {
  it("has no owner column: notes belong to nobody", async () => {
    const { rows } = await api.query(
      "select column_name from information_schema.columns where table_schema = 'notes' and table_name = 'notes'",
    );
    expect(rows.map((r) => r.column_name)).not.toContain("user_id");
  });

  it("needs content and a delete token hash of the right size", async () => {
    await expect(insertNote({ ciphertext: Buffer.alloc(0) })).rejects.toThrow(/check constraint/);
    await expect(insertNote({ tokenHash: randomBytes(16) })).rejects.toThrow(/check constraint/);
  });

  it("gives each lock to one note only", async () => {
    const { lockId } = await insertNote();
    await expect(insertNote({ lockId })).rejects.toThrow(/duplicate key/);
  });

  it("refuses unknown statuses", async () => {
    const { id } = await insertNote();
    await expect(
      api.query("update notes.notes set status = 'open' where id = $1", [id]),
    ).rejects.toThrow(/check constraint/);
  });

  it("lets the api record the first opening and the status, but never change the message or delete", async () => {
    const { id } = await insertNote();
    await api.query("update notes.notes set opened_at = now() where id = $1", [id]);
    await api.query("update notes.notes set status = 'deletion_pending' where id = $1", [id]);
    for (const sql of [
      "update notes.notes set ciphertext = '\\x00' where id = $1",
      "update notes.notes set delete_token_hash = '\\x00' where id = $1",
      "delete from notes.notes where id = $1",
    ]) {
      await expect(api.query(sql, [id])).rejects.toThrow(/permission denied/);
    }
  });

  it("lets the worker remove a note, then its spare copy and lock, and give it its first day again, but change nothing else", async () => {
    const { id, lockId } = await insertNote();
    await api.query(
      "insert into escrow.shares (lock_id, ciphertext, escrow_key_id) values ($1, $2, 'k')",
      [lockId, randomBytes(64)],
    );
    await worker.query("update notes.notes set opened_at = null where id = $1", [id]);
    for (const change of ["ciphertext = 'x'", "status = 'active'", "delete_token_hash = 'x'"])
      await expect(
        worker.query(`update notes.notes set ${change} where id = $1`, [id]),
      ).rejects.toThrow(/permission denied/);
    await worker.query("delete from notes.notes where id = $1", [id]);
    await worker.query("delete from escrow.shares where lock_id = $1", [lockId]);
    await worker.query("delete from timelock.locks where id = $1", [lockId]);
  });
});

describe("deletion.requests", () => {
  const pending = (id = randomUUID()) =>
    api.query(
      `insert into deletion.requests (id, target_type, target_id, requested_at, execute_at)
       values ($1, 'note', $2, now(), now() + interval '7 days')`,
      [randomUUID(), id],
    );

  it("allows one pending request per target, and a new one after cancelling", async () => {
    const target = randomUUID();
    await pending(target);
    await expect(pending(target)).rejects.toThrow(/duplicate key/);
    await api.query("update deletion.requests set cancelled_at = now() where target_id = $1", [
      target,
    ]);
    await pending(target);
  });

  it("is either cancelled or completed, never both", async () => {
    const target = randomUUID();
    await pending(target);
    await api.query("update deletion.requests set cancelled_at = now() where target_id = $1", [
      target,
    ]);
    await expect(
      worker.query("update deletion.requests set completed_at = now() where target_id = $1", [
        target,
      ]),
    ).rejects.toThrow(/check constraint/);
  });

  it("refuses unknown kinds and a wait that ends before it starts", async () => {
    await expect(
      api.query(
        `insert into deletion.requests (id, target_type, target_id, requested_at, execute_at)
         values ($1, 'photo', $2, now(), now() + interval '1 day')`,
        [randomUUID(), randomUUID()],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      api.query(
        `insert into deletion.requests (id, target_type, target_id, requested_at, execute_at)
         values ($1, 'note', $2, now(), now() - interval '1 day')`,
        [randomUUID(), randomUUID()],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("keeps the record when the target is gone (no foreign key)", async () => {
    const { rows } = await api.query(
      `select count(*)::int as n from information_schema.table_constraints
       where table_schema = 'deletion' and constraint_type = 'FOREIGN KEY'`,
    );
    expect(rows[0].n).toBe(0);
  });

  it("lets the api start and cancel, and the worker only mark completion", async () => {
    const target = randomUUID();
    await pending(target);
    await api.query("update deletion.requests set cancelled_at = now() where target_id = $1", [
      target,
    ]);
    await expect(
      api.query("delete from deletion.requests where target_id = $1", [target]),
    ).rejects.toThrow(/permission denied/);
    const other = randomUUID();
    await pending(other);
    await worker.query("update deletion.requests set completed_at = now() where target_id = $1", [
      other,
    ]);
    await expect(
      worker.query("update deletion.requests set execute_at = now() where target_id = $1", [other]),
    ).rejects.toThrow(/permission denied/);
  });
});
