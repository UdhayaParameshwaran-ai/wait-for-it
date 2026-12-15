import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectAs, startTestDatabase, type DatabaseUrls } from "./testing";

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let admin: pg.Client;
let api: pg.Client;
let worker: pg.Client;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  [admin, api, worker] = await Promise.all([
    connectAs(urls.superuser),
    connectAs(urls.api),
    connectAs(urls.worker),
  ]);
}, 180_000);

afterAll(async () => {
  await Promise.all([admin?.end(), api?.end(), worker?.end()]);
  await stop?.();
});

/** A locked item with its lock, ready for an emergency request. */
async function addItem() {
  const userId = randomUUID();
  const lockId = randomUUID();
  const id = randomUUID();
  await admin.query("insert into account.users (id, email) values ($1, $2)", [
    userId,
    `${userId}@example.com`,
  ]);
  await admin.query(
    `insert into timelock.locks (id, format_version, tlock_time_share, drand_chain, drand_round, unlock_at)
     values ($1, 1, 'armored', 'quicknet', 5, now() + interval '30 days')`,
    [lockId],
  );
  const blob = randomBytes(32);
  await admin.query(
    `insert into vault.items (id, user_id, status, lock_id, size_bytes, storage_key, content_sha256, encrypted_meta, wrapped_user_share)
     values ($1, $2, 'locked', $3, 10, $4, $5, $5, $5)`,
    [id, userId, lockId, randomUUID(), blob],
  );
  return { id, userId, lockId };
}

async function addRequest(
  itemId: string,
  overrides: { status?: string; decidedBy?: string | null; releaseAt?: string | null } = {},
) {
  const id = randomUUID();
  await api.query(
    `insert into emergency.requests (id, item_id, status, reason_category, answer_due_at, decided_by, release_at)
     values ($1, $2, $3, 'medical', now() + interval '1 day', $4, $5)`,
    [
      id,
      itemId,
      overrides.status ?? "submitted",
      overrides.decidedBy ?? null,
      overrides.releaseAt ?? null,
    ],
  );
  return id;
}

describe("emergency.requests", () => {
  it("allows one active request per item, but a new one after the last has ended", async () => {
    const item = await addItem();
    const first = await addRequest(item.id);
    await expect(addRequest(item.id)).rejects.toThrow(/requests_one_active_idx/);
    await api.query("update emergency.requests set status = 'cancelled' where id = $1", [first]);
    await expect(addRequest(item.id)).resolves.toBeTruthy();
  });

  it("requires a reviewer and a release time to approve, and a reviewer to refuse", async () => {
    const item = await addItem();
    await expect(addRequest(item.id, { status: "approved" })).rejects.toThrow(
      /requests_decision_check/,
    );
    await expect(addRequest(item.id, { status: "refused" })).rejects.toThrow(
      /requests_decision_check/,
    );
    await expect(
      addRequest(item.id, { status: "approved", decidedBy: item.userId }),
    ).rejects.toThrow(/requests_decision_check/);
    await expect(
      addRequest(item.id, { status: "approved", decidedBy: item.userId, releaseAt: "2030-01-01" }),
    ).resolves.toBeTruthy();
  });

  it("only knows the statuses it should", async () => {
    const item = await addItem();
    await expect(addRequest(item.id, { status: "maybe" })).rejects.toThrow(/requests_status_check/);
  });

  it("cannot be removed with an item that still has one: the item is protected", async () => {
    const item = await addItem();
    await addRequest(item.id);
    await expect(admin.query("delete from vault.items where id = $1", [item.id])).rejects.toThrow(
      /foreign key/,
    );
  });

  it("lets the api create, decide and cancel, but never delete, and the worker only close the loop", async () => {
    const item = await addItem();
    const id = await addRequest(item.id, {
      status: "approved",
      decidedBy: item.userId,
      releaseAt: "2030-01-01",
    });
    await expect(api.query("delete from emergency.requests where id = $1", [id])).rejects.toThrow(
      /permission denied/,
    );
    // The worker may read and move a request to released, nothing else.
    await expect(
      worker.query("update emergency.requests set status = 'released' where id = $1", [id]),
    ).resolves.toBeTruthy();
    await expect(
      worker.query("update emergency.requests set decided_by = $2 where id = $1", [
        id,
        item.userId,
      ]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      worker.query("update emergency.requests set decision_note = 'x' where id = $1", [id]),
    ).rejects.toThrow(/permission denied/);
  });

  it("lets the worker delete requests, so deleting an item can clear them", async () => {
    const item = await addItem();
    const id = await addRequest(item.id);
    await expect(
      worker.query("delete from emergency.requests where id = $1", [id]),
    ).resolves.toBeTruthy();
  });
});

describe("emergency.messages", () => {
  it("keeps a conversation, goes with its request, and can be purged by the worker only", async () => {
    const item = await addItem();
    const request = await addRequest(item.id);
    for (const author of ["user", "reviewer"]) {
      await api.query(
        "insert into emergency.messages (id, request_id, author, body) values ($1, $2, $3, 'hello')",
        [randomUUID(), request, author],
      );
    }
    await expect(
      api.query(
        "insert into emergency.messages (id, request_id, author, body) values ($1, $2, 'robot', 'x')",
        [randomUUID(), request],
      ),
    ).rejects.toThrow(/messages_author_check/);
    await expect(
      api.query("delete from emergency.messages where request_id = $1", [request]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      api.query("update emergency.messages set body = 'edited' where request_id = $1", [request]),
    ).rejects.toThrow(/permission denied/);
    await worker.query("delete from emergency.messages where request_id = $1", [request]);
    const left = await admin.query("select 1 from emergency.messages where request_id = $1", [
      request,
    ]);
    expect(left.rowCount).toBe(0);
  });
});

describe("escrow.releases", () => {
  it("holds at most one release per lock, and an emergency release names its request", async () => {
    const item = await addItem();
    const request = await addRequest(item.id);
    const release = (reason: string, requestId: string | null) =>
      worker.query(
        "insert into escrow.releases (id, lock_id, reason, emergency_request_id, time_share, released_at) values ($1, $2, $3, $4, $5, now())",
        [randomUUID(), item.lockId, reason, requestId, randomBytes(32)],
      );
    await expect(release("emergency", null)).rejects.toThrow(/releases_reason_check/);
    await expect(release("curiosity", request)).rejects.toThrow(/releases_reason_check/);
    await release("emergency", request);
    await expect(release("drand_unavailable", null)).rejects.toThrow(
      /duplicate key|releases_lock_id/,
    );
  });

  it("can be read by the api, but only the worker can create or remove one", async () => {
    const item = await addItem();
    const request = await addRequest(item.id);
    await worker.query(
      "insert into escrow.releases (id, lock_id, reason, emergency_request_id, time_share, released_at) values ($1, $2, 'emergency', $3, $4, now())",
      [randomUUID(), item.lockId, request, randomBytes(32)],
    );
    expect(
      (await api.query("select time_share from escrow.releases where lock_id = $1", [item.lockId]))
        .rowCount,
    ).toBe(1);
    await expect(
      api.query(
        "insert into escrow.releases (id, lock_id, reason, time_share, released_at) values ($1, $2, 'drand_unavailable', $3, now())",
        [randomUUID(), randomUUID(), randomBytes(32)],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      api.query("delete from escrow.releases where lock_id = $1", [item.lockId]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      worker.query("delete from escrow.releases where lock_id = $1", [item.lockId]),
    ).resolves.toBeTruthy();
  });
});
