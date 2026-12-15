import type { Db } from "@wfi/db";
import type { Clock, Logger, Mailer, ObjectStore } from "@wfi/server";
import { PgBoss, type Job } from "pg-boss";
import { jobs as allJobs } from "./jobs";
import type { EscrowKeys } from "./escrow-keys";
import { raiseAlert, resolveAlert } from "./alerts";
import type { Drand } from "./drand";
import type { JobContext, JobDefinition, WorkerSettings } from "./jobs/types";

export type WorkerOptions = {
  databaseUrl: string;
  db: Db;
  clock: Clock;
  logger: Logger;
  config: WorkerSettings;
  storage: ObjectStore;
  mailer: Mailer;
  escrowKeys?: EscrowKeys;
  drand?: Drand;
  jobs?: JobDefinition[];
  pollingIntervalSeconds?: number;
};

export type Worker = {
  boss: PgBoss;
  start(): Promise<void>;
  stop(): Promise<void>;
};

export function createWorker(options: WorkerOptions): Worker {
  const { logger, db, clock, config, storage, mailer, escrowKeys, drand } = options;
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
            await runJob(job, batch, {
              logger: logger.child({ job: job.name }),
              db,
              clock,
              config,
              storage,
              mailer,
              ...(escrowKeys ? { escrowKeys } : {}),
              ...(drand ? { drand } : {}),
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

/**
 * Runs one job. If it fails, an alert is raised (once, however many retries follow) and the
 * failure still goes on to the job queue's own retry. The next success closes the alert.
 */
export async function runJob(job: JobDefinition, batch: Job<unknown>[], ctx: JobContext) {
  try {
    await job.run(batch, ctx);
  } catch (error) {
    ctx.logger.error({ err: error, job: job.name }, "job failed");
    try {
      await raiseAlert(
        ctx,
        `job_failed:${job.name}`,
        `The ${job.name} job is failing`,
        `The ${job.name} job failed. The worker log has the details.`,
      );
    } catch (alertError) {
      ctx.logger.error({ err: alertError }, "could not raise the job alert");
    }
    throw error;
  }
  await resolveAlert(ctx, `job_failed:${job.name}`, `the ${job.name} job is working again`).catch(
    () => undefined,
  );
}
