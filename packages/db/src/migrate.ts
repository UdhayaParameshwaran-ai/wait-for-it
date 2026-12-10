import { createDatabase, queueNames, type Logger } from "@wfi/server";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PgBoss } from "pg-boss";

const APP_ROLES = "wfi_api, wfi_worker";
const QUEUE_SCHEMA = "pgboss";

export type MigrateOptions = {
  /** Connection as wfi_migrator, the only role allowed to change structure. */
  url: string;
  logger: Logger;
  migrationsFolder?: string;
};

/**
 * Brings the database to the current structure. Safe to run repeatedly:
 * every step either checks what exists or does nothing when already done.
 */
export async function migrateDatabase(options: MigrateOptions): Promise<void> {
  const { logger } = options;
  const migrationsFolder =
    options.migrationsFolder ?? fileURLToPath(new URL("../migrations", import.meta.url));
  const database = createDatabase({ url: options.url, maxConnections: 2 });

  try {
    const { rows } = await database.pool.query<{ name: string }>(
      "select current_database() as name",
    );
    const dbName = pg.escapeIdentifier(rows[0]!.name);
    await database.pool.query(`revoke all on database ${dbName} from public`);
    await database.pool.query(`grant connect on database ${dbName} to ${APP_ROLES}`);
    await database.pool.query("revoke create on schema public from public");

    if (existsSync(join(migrationsFolder, "meta", "_journal.json"))) {
      await migrate(database.db, { migrationsFolder });
      logger.info("table migrations applied");
    }

    await installJobQueue(options.url);
    await database.pool.query(`
      grant usage on schema ${QUEUE_SCHEMA} to ${APP_ROLES};
      grant select, insert, update, delete on all tables in schema ${QUEUE_SCHEMA} to ${APP_ROLES};
      grant usage, select, update on all sequences in schema ${QUEUE_SCHEMA} to ${APP_ROLES};
      grant execute on all functions in schema ${QUEUE_SCHEMA} to ${APP_ROLES};
    `);
    logger.info({ queues: queueNames }, "job queue ready");
  } finally {
    await database.close();
  }
}

/** Installs or upgrades pg-boss's own tables and creates every queue. */
async function installJobQueue(url: string) {
  const boss = new PgBoss({
    connectionString: url,
    schema: QUEUE_SCHEMA,
    supervise: false,
    schedule: false,
  });
  await boss.start();
  try {
    const existing = new Set((await boss.getQueues()).map((q) => q.name));
    for (const name of queueNames) {
      if (!existing.has(name)) await boss.createQueue(name);
    }
  } finally {
    await boss.stop({ graceful: false });
  }
}
