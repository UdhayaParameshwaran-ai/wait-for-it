import { createDatabase, createLogger } from "@wfi/server";
import { buildApp } from "./app";
import { readConfig } from "./config";

const config = readConfig();
const logger = createLogger({ level: config.logLevel, name: "api" });
const database = createDatabase({
  url: config.databaseUrl,
  onError: (error) => logger.warn({ err: error }, "database connection lost"),
});
const app = buildApp({ config, logger, database });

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
