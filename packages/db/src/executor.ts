import type { NodePgDatabase } from "drizzle-orm/node-postgres";

/** The database handle the apps get from createDatabase. */
export type Db = NodePgDatabase<Record<string, never>>;

/** Either the database or an open transaction, so repositories work inside both. */
export type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];
