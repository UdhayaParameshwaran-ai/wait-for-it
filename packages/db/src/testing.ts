import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createLogger } from "@wfi/server";
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import pg from "pg";
import { migrateDatabase } from "./migrate";

export type DatabaseUrls = {
  superuser: string;
  migrator: string;
  api: string;
  worker: string;
};

/** Creates the same roles and database as infra/postgres/init.sql. */
export async function createRoles(superuserUrl: string) {
  const sql = readFileSync(new URL("../../../infra/postgres/init.sql", import.meta.url), "utf8");
  const statements = sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  const client = new pg.Client(superuserUrl);
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Starts PostgreSQL in Docker with the app roles, fully migrated. For tests only. */
export async function startTestDatabase(options: { migrate?: boolean } = {}) {
  const container = await new PostgreSqlContainer("postgres:18-alpine").start();
  await createRoles(container.getConnectionUri());
  const base = `${container.getHost()}:${container.getPort()}/waitforit`;
  const urls: DatabaseUrls = {
    superuser: `postgres://${container.getUsername()}:${container.getPassword()}@${base}`,
    migrator: `postgres://wfi_migrator:wfi_migrator_local@${base}`,
    api: `postgres://wfi_api:wfi_api_local@${base}`,
    worker: `postgres://wfi_worker:wfi_worker_local@${base}`,
  };
  if (options.migrate !== false) {
    const silent = createLogger(
      { level: "info", name: "test" },
      new Writable({ write: (_c, _e, d) => d() }),
    );
    await migrateDatabase({ url: urls.migrator, logger: silent });
  }
  return { urls, stop: () => container.stop() };
}

/** A pg client for one role, closed by the caller. */
export async function connectAs(url: string) {
  const client = new pg.Client(url);
  client.on("error", () => {});
  await client.connect();
  return client;
}
