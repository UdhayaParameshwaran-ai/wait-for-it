import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createLogger } from "@wfi/server";
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import pg from "pg";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrateDatabase } from "./migrate";

const silent = createLogger(
  { level: "info", name: "test" },
  new Writable({ write: (_c, _e, d) => d() }),
);

/** Creates the same roles and database as the local Docker setup. */
async function createRoles(superuserUrl: string) {
  const sql = readFileSync(new URL("../../../../infra/postgres/init.sql", import.meta.url), "utf8");
  const statements = sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const client = new pg.Client(superuserUrl);
  await client.connect();
  for (const statement of statements) await client.query(statement);
  await client.end();
}

function urlFor(container: StartedPostgreSqlContainer, user: string, password: string) {
  return `postgres://${user}:${password}@${container.getHost()}:${container.getPort()}/waitforit`;
}

describe("migrateDatabase", () => {
  let container: StartedPostgreSqlContainer;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:18-alpine").start();
    await createRoles(container.getConnectionUri());
    await migrateDatabase({
      url: urlFor(container, "wfi_migrator", "wfi_migrator_local"),
      logger: silent,
    });
  }, 180_000);

  afterAll(async () => {
    await container?.stop();
  });

  it("can run again without changing anything", async () => {
    await expect(
      migrateDatabase({
        url: urlFor(container, "wfi_migrator", "wfi_migrator_local"),
        logger: silent,
      }),
    ).resolves.toBeUndefined();
  });

  it("lets the api role add jobs and the worker role process them, without either creating tables", async () => {
    const api = new PgBoss({
      connectionString: urlFor(container, "wfi_api", "wfi_api_local"),
      migrate: false,
      supervise: false,
      schedule: false,
    });
    const worker = new PgBoss({
      connectionString: urlFor(container, "wfi_worker", "wfi_worker_local"),
      migrate: false,
    });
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

  it("does not let the app roles create tables", async () => {
    for (const [user, password] of [
      ["wfi_api", "wfi_api_local"],
      ["wfi_worker", "wfi_worker_local"],
    ] as const) {
      const client = new pg.Client(urlFor(container, user, password));
      await client.connect();
      await expect(client.query("create table pgboss.sneaky (id int)")).rejects.toThrow(
        /permission denied/,
      );
      await expect(client.query("create schema sneaky")).rejects.toThrow(/permission denied/);
      await client.end();
    }
  });
});
