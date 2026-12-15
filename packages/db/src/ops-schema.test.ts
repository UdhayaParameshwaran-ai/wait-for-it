import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectAs, startTestDatabase, type DatabaseUrls } from "./testing";

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let api: pg.Client;
let worker: pg.Client;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  [api, worker] = await Promise.all([connectAs(urls.api), connectAs(urls.worker)]);
}, 180_000);

afterAll(async () => {
  await Promise.all([api?.end(), worker?.end()]);
  await stop?.();
});

describe("ops.alerts", () => {
  it("keeps one row per problem, which the worker can raise, update and resolve", async () => {
    await worker.query(
      "insert into ops.alerts (key, raised_at, detail) values ('drand_down', now(), 'x')",
    );
    await expect(
      worker.query(
        "insert into ops.alerts (key, raised_at, detail) values ('drand_down', now(), 'y')",
      ),
    ).rejects.toThrow(/duplicate key/);
    await expect(
      worker.query("update ops.alerts set resolved_at = now() where key = 'drand_down'"),
    ).resolves.toBeTruthy();
  });

  it("is invisible to the api", async () => {
    await expect(api.query("select * from ops.alerts")).rejects.toThrow(/permission denied/);
    await expect(api.query("select * from ops.checks")).rejects.toThrow(/permission denied/);
  });
});

describe("ops.checks", () => {
  it("records each check, which the worker can read and prune", async () => {
    const name = `drand-${randomUUID()}`;
    await worker.query(
      "insert into ops.checks (id, name, ok, detail) values ($1, $2, true, 'round 1')",
      [randomUUID(), name],
    );
    await expect(
      worker.query("insert into ops.checks (id, name, ok, detail) values ($1, $2, null, '')", [
        randomUUID(),
        name,
      ]),
    ).rejects.toThrow(/null value/);
    const rows = await worker.query("select ok from ops.checks where name = $1", [name]);
    expect(rows.rows).toEqual([{ ok: true }]);
    await worker.query("delete from ops.checks where name = $1", [name]);
    expect((await worker.query("select 1 from ops.checks where name = $1", [name])).rowCount).toBe(
      0,
    );
  });
});
