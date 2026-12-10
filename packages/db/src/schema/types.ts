import { customType } from "drizzle-orm/pg-core";

/** Case-insensitive text (PostgreSQL citext extension). */
export const citext = customType<{ data: string }>({
  dataType: () => "citext",
});

/** Raw bytes, stored as bytea and read as a Buffer. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});
