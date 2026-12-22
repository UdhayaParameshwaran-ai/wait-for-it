import type { Db } from "@wfi/db";
import type { Drand } from "../drand";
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
  /** Where alerts go. Without it they are only logged. */
  opsEmail: string | null;
  /** Told when an emergency request has waited too long. */
  reviewerEmails: string[];
  /** Minutes of failed drand checks before we alert. */
  drandDownMinutes: number;
  /** How many rounds (3 seconds each) behind the clock still counts as healthy. */
  drandMaxLagRounds: number;
  /** Hours drand must be down, and an item past its date, before we release its time share. */
  drandReleaseHours: number;
  /** Hours an emergency request may wait before reviewers are warned. */
  emergencyAlertHours: number;
};

export type JobContext = {
  logger: Logger;
  db: Db;
  clock: Clock;
  storage: ObjectStore;
  mailer: Mailer;
  /** Absent when no escrow key is configured: emergency releases then wait. */
  escrowKeys?: EscrowKeys;
  /** Absent in tests that do not need drand. */
  drand?: Drand;
  config: WorkerSettings;
};

export type JobDefinition<T = unknown> = {
  /** Must also be listed in queueNames (@wfi/server), so migrations create the queue. */
  name: string;
  /** Optional cron schedule, evaluated in UTC. */
  cron?: string;
  run(jobs: Job<T>[], context: JobContext): Promise<void>;
};
