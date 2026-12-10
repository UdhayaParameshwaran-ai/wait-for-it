import { startTestDatabase, type DatabaseUrls } from "@wfi/db/testing";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrls: DatabaseUrls;
  }
}

/** One migrated PostgreSQL for the whole run; tests keep apart by using fresh emails. */
export default async function setup(project: TestProject) {
  const database = await startTestDatabase();
  project.provide("databaseUrls", database.urls);
  return () => database.stop();
}
