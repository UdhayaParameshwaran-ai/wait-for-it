import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, type Database } from "./database";

describe("createDatabase", () => {
  let container: StartedPostgreSqlContainer;
  let database: Database;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:18-alpine").start();
    database = createDatabase({ url: container.getConnectionUri() });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("answers a ping when the database is reachable", async () => {
    await expect(database.ping()).resolves.toBeUndefined();
  });

  it("survives the server dropping idle connections, reports it, and reconnects", async () => {
    const errors: unknown[] = [];
    const resilient = createDatabase({
      url: container.getConnectionUri(),
      onError: (e) => errors.push(e),
    });
    await resilient.ping(); // leaves an idle connection in the pool

    const admin = createDatabase({ url: container.getConnectionUri() });
    await admin.pool.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where pid <> pg_backend_pid() and datname = current_database()",
    );
    await admin.close();
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(errors.length).toBeGreaterThan(0);
    await expect(resilient.ping()).resolves.toBeUndefined();
    await resilient.close();
  });

  it("fails the ping once closed", async () => {
    const other = createDatabase({ url: container.getConnectionUri() });
    await other.close();
    await expect(other.ping()).rejects.toThrow();
  });
});
