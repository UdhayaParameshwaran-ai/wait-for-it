import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

const base = { DATABASE_URL: "postgres://api:pw@localhost:5432/waitforit" };

describe("readConfig", () => {
  it("uses safe defaults for optional settings", () => {
    const config = readConfig(base);
    expect(config).toMatchObject({
      nodeEnv: "development",
      isProduction: false,
      port: 3000,
      host: "127.0.0.1",
      logLevel: "info",
      corsOrigins: [],
      rateLimitPerMinute: 300,
    });
  });

  it("splits the allowed origins list", () => {
    const config = readConfig({
      ...base,
      CORS_ORIGINS: "https://app.example, https://admin.example",
    });
    expect(config.corsOrigins).toEqual(["https://app.example", "https://admin.example"]);
  });

  it("refuses to start without a database URL", () => {
    expect(() => readConfig({})).toThrow(/DATABASE_URL/);
  });

  it("refuses an origin that is not a URL", () => {
    expect(() => readConfig({ ...base, CORS_ORIGINS: "not a url" })).toThrow(/CORS_ORIGINS/);
  });
});
