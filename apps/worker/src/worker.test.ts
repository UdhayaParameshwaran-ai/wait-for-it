import { startTestDatabase } from "@wfi/db/testing";
import { createDatabase, createLogger, memoryObjectStore, systemClock } from "@wfi/server";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWorker, type Worker } from "./worker";

describe("worker", () => {
  let database: ReturnType<typeof createDatabase>;
  let stopDatabase: () => Promise<unknown>;
  let worker: Worker;
  const lines: string[] = [];

  beforeAll(async () => {
    const test = await startTestDatabase();
    stopDatabase = test.stop;
    database = createDatabase({ url: test.urls.worker });
    const stream = new Writable({
      write(chunk, _e, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    worker = createWorker({
      databaseUrl: test.urls.worker,
      db: database.db,
      clock: systemClock,
      config: {
        sessionIdleDays: 7,
        appOrigin: "http://localhost:5173",
        noteOpenedDays: 1,
        noteUnopenedDays: 30,
        opsEmail: null,
        reviewerEmails: [],
        drandDownMinutes: 15,
        drandMaxLagRounds: 20,
        drandReleaseHours: 24,
        emergencyAlertHours: 12,
      },
      storage: memoryObjectStore(),
      mailer: { send: async () => {} },
      logger: createLogger({ level: "info", name: "worker-test" }, stream),
      pollingIntervalSeconds: 0.5,
    });
    await worker.start();
  }, 120_000);

  afterAll(async () => {
    await worker?.stop();
    await database?.close();
    await stopDatabase?.();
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

  it("schedules the heartbeat every minute and clean-up every hour", async () => {
    const schedules = await worker.boss.getSchedules();
    expect(schedules.map((s) => [s.name, s.cron])).toContainEqual(["heartbeat", "* * * * *"]);
    expect(schedules.map((s) => [s.name, s.cron])).toContainEqual(["cleanup", "0 * * * *"]);
  });
});
