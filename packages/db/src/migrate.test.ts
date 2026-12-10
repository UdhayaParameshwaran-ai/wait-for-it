import { createLogger } from "@wfi/server";
import { Writable } from "node:stream";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrateDatabase } from "./migrate";
import { connectAs, startTestDatabase, type DatabaseUrls } from "./testing";

const silent = createLogger(
  { level: "info", name: "test" },
  new Writable({ write: (_c, _e, d) => d() }),
);

describe("migrateDatabase", () => {
  let urls: DatabaseUrls;
  let stop: () => Promise<unknown>;

  beforeAll(async () => {
    ({ urls, stop } = await startTestDatabase());
  }, 180_000);

  afterAll(async () => {
    await stop?.();
  });

  it("can run again without changing anything", async () => {
    await expect(migrateDatabase({ url: urls.migrator, logger: silent })).resolves.toBeUndefined();
  });

  it("lets the api role add jobs and the worker role process them", async () => {
    const api = new PgBoss({
      connectionString: urls.api,
      migrate: false,
      supervise: false,
      schedule: false,
    });
    const worker = new PgBoss({ connectionString: urls.worker, migrate: false });
    await api.start();
    await worker.start();

    const seen: string[] = [];
    await worker.work("heartbeat", { pollingIntervalSeconds: 0.5 }, async (jobs) => {
      for (const job of jobs) seen.push(job.id);
    });
    const id = await api.send("heartbeat", {});

    await expect.poll(() => seen, { timeout: 15_000, interval: 250 }).toContain(id);
    await api.stop({ graceful: false });
    await worker.stop({ graceful: false });
  });

  it("does not let the app roles create tables or schemas", async () => {
    for (const url of [urls.api, urls.worker]) {
      const client = await connectAs(url);
      await expect(client.query("create table pgboss.sneaky (id int)")).rejects.toThrow(
        /permission denied/,
      );
      await expect(client.query("create schema sneaky")).rejects.toThrow(/permission denied/);
      await client.end();
    }
  });
});
