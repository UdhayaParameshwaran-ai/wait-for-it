import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

const base = {
  DATABASE_URL: "postgres://w:p@localhost:5432/waitforit",
  STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  STORAGE_ACCESS_KEY_ID: "key",
  STORAGE_SECRET_ACCESS_KEY: "secret",
};

describe("readConfig", () => {
  it("reads the database URL and defaults the log level", () => {
    const config = readConfig(base);
    expect(config).toEqual({
      databaseUrl: "postgres://w:p@localhost:5432/waitforit",
      logLevel: "info",
      sessionIdleDays: 7,
      appOrigin: "http://localhost:5173",
      escrowKeys: null,
      opsEmail: null,
      reviewerEmails: [],
      drandRelays: expect.arrayContaining(["https://api.drand.sh"]),
      drandDownMinutes: 15,
      drandMaxLagRounds: 20,
      drandReleaseHours: 24,
      emergencyAlertHours: 12,
      noteOpenedDays: 1,
      noteUnopenedDays: 30,
      smtpUrl: "smtp://localhost:1025",
      mailFrom: "Wait For It <no-reply@localhost>",
      storage: {
        endpoint: "http://127.0.0.1:9000",
        region: "us-east-1",
        bucket: "wfi-items",
        accessKeyId: "key",
        secretAccessKey: "secret",
      },
    });
  });

  it("refuses to start without a database URL or storage", () => {
    expect(() => readConfig({})).toThrow(/DATABASE_URL/);
    const { STORAGE_ENDPOINT: _e, ...withoutStorage } = base;
    expect(() => readConfig(withoutStorage)).toThrow(/STORAGE_ENDPOINT/);
  });
});
