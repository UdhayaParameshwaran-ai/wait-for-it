import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";

export type Database = {
  db: NodePgDatabase;
  pool: pg.Pool;
  ping(): Promise<void>;
  close(): Promise<void>;
};

export type DatabaseOptions = {
  url: string;
  maxConnections?: number;
  /** Called when an idle connection breaks, e.g. the database restarted. */
  onError?: (error: Error) => void;
};

export function createDatabase(options: DatabaseOptions): Database {
  const pool = new pg.Pool({
    connectionString: options.url,
    max: options.maxConnections ?? 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  // The pool discards the broken connection and opens a new one when needed.
  pool.on("error", (error) => options.onError?.(error));

  return {
    db: drizzle(pool),
    pool,
    async ping() {
      await pool.query("select 1");
    },
    async close() {
      await pool.end();
    },
  };
}
