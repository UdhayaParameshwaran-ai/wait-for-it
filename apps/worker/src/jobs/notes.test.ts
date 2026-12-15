import { connectAs, startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import { createDatabase, createLogger, fixedClock, memoryObjectStore } from "@wfi/server";
import { randomBytes, randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expireNotes } from "./expire-notes";
import { processDeletions } from "./process-deletions";
import type { JobDefinition } from "./types";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-06-01T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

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

/** A note with its lock and spare copy. `unlockAt` and `openedAt` decide where it is in its life. */
async function addNote(opts: { unlockAt: Date; openedAt?: Date | null; status?: string }) {
  const lockId = randomUUID();
  const id = randomUUID();
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at, created_at)
     values ($1, 1, 'armored', 'quicknet', 7, $2, $3)`,
    [lockId, opts.unlockAt, new Date(opts.unlockAt.getTime() - 100 * DAY)],
  );
  await admin.query(
    "insert into escrow.shares (lock_id, ciphertext, escrow_key_id) values ($1, $2, 'k')",
    [lockId, randomBytes(40)],
  );
  await admin.query(
    `insert into notes.notes (id, status, lock_id, ciphertext, delete_token_hash, opened_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [id, opts.status ?? "active", lockId, randomBytes(50), randomBytes(32), opts.openedAt ?? null],
  );
  return { id, lockId };
}

async function addDeletion(
  noteId: string,
  executeAt: Date,
  state: "pending" | "cancelled" = "pending",
) {
  const id = randomUUID();
  await admin.query(
    `insert into deletion.requests (id, target_type, target_id, requested_at, execute_at, cancelled_at)
     values ($1, 'note', $2, $3, $4, $5)`,
    [
      id,
      noteId,
      new Date(executeAt.getTime() - 7 * DAY),
      executeAt,
      state === "cancelled" ? ago(DAY) : null,
    ],
  );
  return id;
}

const exists = async (table: string, column: string, id: string) =>
  (await admin.query(`select 1 from ${table} where ${column} = $1`, [id])).rowCount === 1;

async function run(job: JobDefinition) {
  const database = createDatabase({ url: urls.worker });
  const logger = createLogger(
    { level: "info", name: "test" },
    new Writable({ write: (_c, _e, d) => d() }),
  );
  try {
    await job.run([], {
      db: database.db,
      logger,
      clock: fixedClock(now),
      storage: memoryObjectStore(),
      mailer: { send: async () => {} },
      config: {
        sessionIdleDays: 7,
        appOrigin: "http://localhost:5173",
        noteOpenedDays: 1,
        noteUnopenedDays: 30,
      },
    });
  } finally {
    await database.close();
  }
}

const gone = async (n: { id: string; lockId: string }) =>
  !(await exists("notes.notes", "id", n.id)) &&
  !(await exists("escrow.shares", "lock_id", n.lockId)) &&
  !(await exists("timelock.locks", "id", n.lockId));

describe("process-deletions job", () => {
  it("deletes a note whose 7 days are over: spare copy, note and lock, and records that it happened", async () => {
    const note = await addNote({ unlockAt: ago(DAY) });
    const request = await addDeletion(note.id, ago(1000));
    await run(processDeletions);
    expect(await gone(note)).toBe(true);
    const [row] = (
      await admin.query("select completed_at from deletion.requests where id = $1", [request])
    ).rows;
    expect(row.completed_at).toEqual(now);
    const events = (
      await admin.query("select actor_type, outcome from audit.events where target_id = $1", [
        note.id,
      ])
    ).rows;
    expect(events).toEqual([{ actor_type: "system", outcome: "success" }]);
  });

  it("leaves alone a deletion still waiting, and one that was cancelled", async () => {
    const waiting = await addNote({ unlockAt: ago(DAY), status: "deletion_pending" });
    await addDeletion(waiting.id, new Date(now.getTime() + DAY));
    const cancelled = await addNote({ unlockAt: ago(DAY) });
    await addDeletion(cancelled.id, ago(DAY), "cancelled");
    await run(processDeletions);
    expect(await exists("notes.notes", "id", waiting.id)).toBe(true);
    expect(await exists("notes.notes", "id", cancelled.id)).toBe(true);
  });

  it("finishes the record even when the note is already gone, and can safely run twice", async () => {
    const note = await addNote({ unlockAt: ago(DAY) });
    const request = await addDeletion(note.id, ago(1000));
    await admin.query("delete from notes.notes where id = $1", [note.id]);
    await run(processDeletions);
    await run(processDeletions);
    const [row] = (
      await admin.query("select completed_at from deletion.requests where id = $1", [request])
    ).rows;
    expect(row.completed_at).toEqual(now);
  });

  it("runs every minute", () => {
    expect(processDeletions.cron).toBe("* * * * *");
  });
});

describe("expire-notes job", () => {
  it("removes a note a day after it was first opened, and keeps a fresher one", async () => {
    const old = await addNote({ unlockAt: ago(3 * DAY), openedAt: ago(DAY + 1000) });
    const fresh = await addNote({ unlockAt: ago(3 * DAY), openedAt: ago(DAY - 60_000) });
    await run(expireNotes);
    expect(await gone(old)).toBe(true);
    expect(await exists("notes.notes", "id", fresh.id)).toBe(true);
  });

  it("removes a note nobody opened 30 days after its reveal, and keeps one still inside that time", async () => {
    const forgotten = await addNote({ unlockAt: ago(30 * DAY + 1000) });
    const recent = await addNote({ unlockAt: ago(29 * DAY) });
    const notYet = await addNote({ unlockAt: new Date(now.getTime() + DAY) });
    await run(expireNotes);
    expect(await gone(forgotten)).toBe(true);
    expect(await exists("notes.notes", "id", recent.id)).toBe(true);
    expect(await exists("notes.notes", "id", notYet.id)).toBe(true);
  });

  it("audits each removal as the system, without anything about the note", async () => {
    const note = await addNote({ unlockAt: ago(40 * DAY) });
    await run(expireNotes);
    const events = (
      await admin.query(
        "select action, actor_type, details from audit.events where target_id = $1",
        [note.id],
      )
    ).rows;
    expect(events).toEqual([{ action: "note.expired", actor_type: "system", details: {} }]);
  });
});
