import { createDatabase, createLogger, s3ObjectStore, systemClock } from "@wfi/server";
import { buildApp } from "./app";
import { readConfig } from "./config";
import { openidGoogle } from "./modules/auth/google";
import { smtpMailer } from "./modules/notifications/mailer";

const config = readConfig();
const logger = createLogger({ level: config.logLevel, name: "api" });
const database = createDatabase({
  url: config.databaseUrl,
  onError: (error) => logger.warn({ err: error }, "database connection lost"),
});
const mailer = smtpMailer({ url: config.smtpUrl, from: config.mailFrom });
// Google returns the browser to the web origin, which forwards /v1 to this API.
const google = config.google
  ? openidGoogle({ ...config.google, redirectUri: `${config.appOrigin}/v1/auth/google/callback` })
  : undefined;
const storage = s3ObjectStore(config.storage);
// Production buckets are made by infrastructure; locally, make one on first run.
if (!config.isProduction) await storage.ensureBucket();
const app = buildApp({ config, logger, database, mailer, storage, clock: systemClock, google });

// A half-broken process is worse than a clean restart by the host.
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
  const timer = setTimeout(() => process.exit(1), 10_000);
  try {
    await app.close(); // finishes in-flight requests
    await database.close();
    mailer.close();
    clearTimeout(timer);
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "shutdown failed");
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ port: config.port, host: config.host });
