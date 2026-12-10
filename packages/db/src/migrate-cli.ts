import { createLogger, loadEnv } from "@wfi/server";
import { z } from "zod";
import { migrateDatabase } from "./migrate";

const env = loadEnv(z.object({ MIGRATOR_DATABASE_URL: z.url() }));
const logger = createLogger({ level: "info", name: "migrate" });

try {
  await migrateDatabase({ url: env.MIGRATOR_DATABASE_URL, logger });
  logger.info("database is up to date");
} catch (error) {
  logger.fatal({ err: error }, "migration failed");
  process.exitCode = 1;
}
