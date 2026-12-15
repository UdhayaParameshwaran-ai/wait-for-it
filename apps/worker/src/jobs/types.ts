import type { Db } from "@wfi/db";
import type { EscrowKeys } from "../escrow-keys";
import type { Clock, Logger, Mailer, ObjectStore } from "@wfi/server";
import type { Job } from "pg-boss";

export type WorkerSettings = {
  sessionIdleDays: number;
  appOrigin: string;
  /** Days a note lives after it is first opened. */
  noteOpenedDays: number;
  /** Days a note that was never opened lives after its reveal. */
  noteUnopenedDays: number;
};

export type JobContext = {
  logger: Logger;
  db: Db;
  clock: Clock;
  storage: ObjectStore;
  mailer: Mailer;
  /** Absent when no escrow key is configured: emergency releases then wait. */
  escrowKeys?: EscrowKeys;
  config: WorkerSettings;
};

export type JobDefinition<T = unknown> = {
  /** Must also be listed in queueNames (@wfi/server), so migrations create the queue. */
  name: string;
  /** Optional cron schedule, evaluated in UTC. */
  cron?: string;
  run(jobs: Job<T>[], context: JobContext): Promise<void>;
};
