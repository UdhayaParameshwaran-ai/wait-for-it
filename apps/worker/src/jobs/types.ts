import type { Logger } from "@wfi/server";
import type { Job } from "pg-boss";

export type JobContext = { logger: Logger };

export type JobDefinition<T = unknown> = {
  name: string;
  /** Optional cron schedule, evaluated in UTC. */
  cron?: string;
  run(jobs: Job<T>[], context: JobContext): Promise<void>;
};
