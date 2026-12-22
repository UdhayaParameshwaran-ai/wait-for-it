import { describe, expect, it } from "vitest";
import { readConfig } from "./config";

const base = {
  DATABASE_URL: "postgres://api:pw@localhost:5432/waitforit",
  STORAGE_ENDPOINT: "http://127.0.0.1:9000",
  STORAGE_ACCESS_KEY_ID: "key",
  STORAGE_SECRET_ACCESS_KEY: "secret",
  ESCROW_KEY_ID: "dev-1",
  ESCROW_PUBLIC_KEY: "A".repeat(392),
};

describe("readConfig", () => {
  it("uses safe defaults for optional settings", () => {
    const config = readConfig(base);
    expect(config).toMatchObject({
      nodeEnv: "development",
      isProduction: false,
      port: 3000,
      host: "127.0.0.1",
      logLevel: "info",
      appOrigin: "http://localhost:5173",
      corsOrigins: [],
      rateLimitPerMinute: 300,
      smtpUrl: "smtp://localhost:1025",
      mailFrom: "Wait For It <no-reply@localhost>",
      signInLinkMinutes: 15,
      sessionMaxAgeDays: 30,
      sessionIdleDays: 7,
      google: null,
      storage: { endpoint: "http://127.0.0.1:9000", region: "us-east-1", bucket: "wfi-items" },
      escrow: { keyId: "dev-1" },
      emergency: {
        reasons: expect.any(Array),
        waitHours: 72,
        answerHours: 24,
        reviewerEmails: [],
      },
      notes: {
        maxBytes: 20_000,
        openedDays: 1,
        unopenedDays: 30,
        deletionWaitDays: 7,
        createsPerHour: 20,
      },
      vault: {
        maxFileBytes: 25 * 1024 * 1024,
        quotaBytes: 100 * 1024 * 1024,
        minLockDays: 1,
        maxLockDays: 3650,
        uploadLinkMinutes: 30,
      },
    });
  });

  it("lets the vault limits change without code", () => {
    const { vault } = readConfig({
      ...base,
      VAULT_MAX_FILE_MB: "5",
      VAULT_QUOTA_MB: "50",
      LOCK_MIN_DAYS: "2",
      LOCK_MAX_DAYS: "30",
    });
    expect(vault).toMatchObject({
      maxFileBytes: 5 * 1024 * 1024,
      quotaBytes: 50 * 1024 * 1024,
      minLockDays: 2,
      maxLockDays: 30,
    });
    expect(() => readConfig({ ...base, LOCK_MIN_DAYS: "40", LOCK_MAX_DAYS: "30" })).toThrow(
      /LOCK_MAX_DAYS/,
    );
  });

  it("allows locks shorter than a day only outside production, for end-to-end tests", () => {
    expect(readConfig({ ...base, LOCK_MIN_DAYS: "0" }).vault.minLockDays).toBe(0);
    expect(() =>
      readConfig({
        ...base,
        NODE_ENV: "production",
        APP_ORIGIN: "https://x.example",
        LOCK_MIN_DAYS: "0",
      }),
    ).toThrow(/LOCK_MIN_DAYS/);
  });

  it("requires storage and the escrow public key", () => {
    const { ESCROW_PUBLIC_KEY: _key, ...withoutKey } = base;
    expect(() => readConfig(withoutKey)).toThrow(/ESCROW_PUBLIC_KEY/);
    const { STORAGE_ENDPOINT: _endpoint, ...withoutStorage } = base;
    expect(() => readConfig(withoutStorage)).toThrow(/STORAGE_ENDPOINT/);
  });

  it("trusts no proxy unless told to, and accepts only addresses and ranges", () => {
    expect(readConfig(base).trustedProxies).toEqual([]);
    expect(
      readConfig({ ...base, TRUSTED_PROXIES: "10.0.0.0/8, 192.0.2.1,uniquelocal,fd00::/8" })
        .trustedProxies,
    ).toEqual(["10.0.0.0/8", "192.0.2.1", "uniquelocal", "fd00::/8"]);
    for (const bad of ["true", "*", "10.0.0.0/99", "proxy.example"])
      expect(() => readConfig({ ...base, TRUSTED_PROXIES: bad })).toThrow(/TRUSTED_PROXIES/);
  });

  it("requires the app origin in production", () => {
    expect(() => readConfig({ ...base, NODE_ENV: "production" })).toThrow(/APP_ORIGIN/);
  });

  it("turns on Google only when both client settings are given", () => {
    expect(readConfig({ ...base, GOOGLE_CLIENT_ID: "id" }).google).toBeNull();
    expect(
      readConfig({ ...base, GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" }).google,
    ).toEqual({
      clientId: "id",
      clientSecret: "secret",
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
