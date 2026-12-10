import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createLogger, queueNames } from "@wfi/server";
import { Writable } from "node:stream";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorker, type Worker } from "./worker";

describe("worker", () => {
  let container: StartedPostgreSqlContainer;
  let worker: Worker;
  const lines: string[] = [];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:18-alpine").start();
    // Stands in for the migration runner, which owns the queue tables.
    const installer = new PgBoss({
      connectionString: container.getConnectionUri(),
      schema: "pgboss",
      supervise: false,
      schedule: false,
    });
    await installer.start();
    for (const name of queueNames) await installer.createQueue(name);
    await installer.stop({ graceful: false });
    const stream = new Writable({
      write(chunk, _e, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    worker = createWorker({
      databaseUrl: container.getConnectionUri(),
      logger: createLogger({ level: "info", name: "worker-test" }, stream),
      pollingIntervalSeconds: 0.5,
    });
    await worker.start();
  }, 120_000);

  afterAll(async () => {
    await worker?.stop();
    await container?.stop();
  });

  it("runs a queued heartbeat job", async () => {
    await worker.boss.send("heartbeat", {});
    await expect
      .poll(() => lines.some((line) => line.includes('"msg":"heartbeat"')), {
        timeout: 15_000,
        interval: 250,
      })
      .toBe(true);
  });

  it("schedules the heartbeat every minute", async () => {
    const schedules = await worker.boss.getSchedules();
    expect(schedules.map((s) => [s.name, s.cron])).toContainEqual(["heartbeat", "* * * * *"]);
  });
});
