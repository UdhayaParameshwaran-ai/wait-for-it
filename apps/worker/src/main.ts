import { createDatabase, createLogger, s3ObjectStore, smtpMailer, systemClock } from "@wfi/server";
import { httpDrand } from "./drand";
import { localEscrowKeys } from "./escrow-keys";
import { readConfig } from "./config";
import { createWorker } from "./worker";

const config = readConfig();
const logger = createLogger({ level: config.logLevel, name: "worker" });
const database = createDatabase({
  url: config.databaseUrl,
  onError: (error) => logger.warn({ err: error }, "database connection lost"),
});
const mailer = smtpMailer({ url: config.smtpUrl, from: config.mailFrom });
const worker = createWorker({
  databaseUrl: config.databaseUrl,
  db: database.db,
  clock: systemClock,
  logger,
  config: {
    sessionIdleDays: config.sessionIdleDays,
    appOrigin: config.appOrigin,
    noteOpenedDays: config.noteOpenedDays,
    noteUnopenedDays: config.noteUnopenedDays,
    opsEmail: config.opsEmail,
    reviewerEmails: config.reviewerEmails,
    drandDownMinutes: config.drandDownMinutes,
    drandMaxLagRounds: config.drandMaxLagRounds,
    drandReleaseHours: config.drandReleaseHours,
    emergencyAlertHours: config.emergencyAlertHours,
  },
  storage: s3ObjectStore(config.storage),
  mailer,
  drand: httpDrand(config.drandRelays),
  ...(config.escrowKeys ? { escrowKeys: localEscrowKeys(config.escrowKeys) } : {}),
});

process.on("unhandledRejection", (reason) => {
  logger.fatal({ err: reason }, "unhandled rejection");
  process.exit(1);
});
process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "uncaught exception");
  process.exit(1);
});

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "shutting down");
  try {
    await worker.stop();
    await database.close();
    mailer.close();
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "shutdown failed");
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await worker.start();
