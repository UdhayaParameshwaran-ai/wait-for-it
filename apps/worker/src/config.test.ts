import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

describe("readConfig", () => {
  it("reads the database URL and defaults the log level", () => {
    const config = readConfig({ DATABASE_URL: "postgres://w:p@localhost:5432/waitforit" });
    expect(config).toEqual({
      databaseUrl: "postgres://w:p@localhost:5432/waitforit",
      logLevel: "info",
      sessionIdleDays: 7,
    });
  });

  it("refuses to start without a database URL", () => {
    expect(() => readConfig({})).toThrow(/DATABASE_URL/);
  });
});
