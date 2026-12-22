/**
 * Every job queue. Migrations create them; the worker handles them;
 * the API may add jobs to them. Add a name here before using a new queue.
 */
export const queueNames = [
  "heartbeat",
  "cleanup",
  "unlock-notice",
  "process-deletions",
  "expire-notes",
  "release-emergency",
  "purge-emergency-reasons",
  "check-drand",
  "release-outage",
  "check-overdue-emergency",
] as const;

export type QueueName = (typeof queueNames)[number];
