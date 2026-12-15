import type { Db } from "@wfi/db";
import type { Clock, Logger, Mailer, ObjectStore } from "@wfi/server";
import { PgBoss } from "pg-boss";
import { jobs as allJobs } from "./jobs";
import type { EscrowKeys } from "./escrow-keys";
import type { JobDefinition, WorkerSettings } from "./jobs/types";

export type WorkerOptions = {
  databaseUrl: string;
  db: Db;
  clock: Clock;
  logger: Logger;
  config: WorkerSettings;
  storage: ObjectStore;
  mailer: Mailer;
  escrowKeys?: EscrowKeys;
  jobs?: JobDefinition[];
  pollingIntervalSeconds?: number;
};

export type Worker = {
  boss: PgBoss;
  start(): Promise<void>;
  stop(): Promise<void>;
};

export function createWorker(options: WorkerOptions): Worker {
  const { logger, db, clock, config, storage, mailer, escrowKeys } = options;
  const jobs = options.jobs ?? allJobs;
  // The queue tables and queues are created by migrations (pnpm db:migrate); the
  // worker role may use them but not change them.
  const boss = new PgBoss({
    connectionString: options.databaseUrl,
    schema: "pgboss",
    migrate: false,
  });

  boss.on("error", (error) => logger.error({ err: error }, "job queue error"));

  return {
    boss,
    async start() {
      await boss.start();
      for (const job of jobs) {
        await boss.work(
          job.name,
          { pollingIntervalSeconds: options.pollingIntervalSeconds ?? 2 },
          async (batch) => {
            await job.run(batch, {
              logger: logger.child({ job: job.name }),
              db,
              clock,
              config,
              storage,
              mailer,
              ...(escrowKeys ? { escrowKeys } : {}),
            });
          },
        );
        if (job.cron) await boss.schedule(job.name, job.cron);
      }
      logger.info({ jobs: jobs.map((j) => j.name) }, "worker started");
    },
    async stop() {
      // Lets running jobs finish before closing.
      await boss.stop({ graceful: true, timeout: 10_000 });
    },
  };
}
