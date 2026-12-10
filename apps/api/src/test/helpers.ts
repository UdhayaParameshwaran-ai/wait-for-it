import { createDatabase, createLogger, fixedClock } from "@wfi/server";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import pg from "pg";
import { inject } from "vitest";
import { buildApp, type AppConfig, type AppDeps } from "../app";
import type { MailMessage } from "../modules/notifications/mailer";

export const WEB_ORIGIN = "http://localhost:5173";
export const SESSION_COOKIE = "__Host-session";

export const testConfig: AppConfig = {
  isProduction: false,
  corsOrigins: [],
  rateLimitPerMinute: 1000,
  appOrigin: WEB_ORIGIN,
  sessionMaxAgeDays: 30,
  sessionIdleDays: 7,
  signInLinkMinutes: 15,
};

/** Silent unless TEST_LOGS=1, which prints app logs while debugging a test. */
const silentLogger = () =>
  process.env["TEST_LOGS"] === "1"
    ? createLogger({ level: "debug", name: "test" })
    : createLogger({ level: "info", name: "test" }, new Writable({ write: (_c, _e, d) => d() }));

export function memoryMailer() {
  const sent: MailMessage[] = [];
  return {
    sent,
    async send(message: MailMessage) {
      sent.push(message);
    },
  };
}

const noDatabase = new Proxy(
  {},
  {
    get() {
      throw new Error("This test app has no database");
    },
  },
) as never;

/** An app with no database, for tests of plumbing such as errors and headers. */
export function testApp(
  overrides: Partial<Omit<AppDeps, "config">> & { config?: Partial<AppConfig> } = {},
) {
  return buildApp({
    logger: silentLogger(),
    database: { db: noDatabase, ping: async () => {} },
    mailer: memoryMailer(),
    clock: fixedClock(new Date("2027-01-01T00:00:00Z")),
    ...overrides,
    config: { ...testConfig, ...overrides.config },
  });
}

/** An app on the shared test database, as the api role, with a controllable clock. */
export function dbTestApp(
  overrides: Partial<Omit<AppDeps, "config">> & { config?: Partial<AppConfig> } = {},
) {
  const database = createDatabase({ url: inject("databaseUrls").api, maxConnections: 4 });
  const mailer = memoryMailer();
  const clock = fixedClock(new Date());
  const app = buildApp({
    logger: silentLogger(),
    database,
    mailer,
    clock,
    ...overrides,
    config: { ...testConfig, ...overrides.config },
  });
  app.addHook("onClose", () => database.close());
  return { app, mailer, clock, database };
}

export const uniqueEmail = () => `${randomUUID()}@example.com`;

/** Reads tables the api role may not read (such as audit), as the superuser. */
export async function superuserQuery<T extends pg.QueryResultRow>(
  text: string,
  values: unknown[] = [],
) {
  const client = new pg.Client(inject("databaseUrls").superuser);
  await client.connect();
  try {
    return (await client.query<T>(text, values)).rows;
  } finally {
    await client.end();
  }
}

type TestContext = ReturnType<typeof dbTestApp>;

/** Signs in through the real email-link flow and returns the session cookie value. */
export async function signInAs(ctx: TestContext, email = uniqueEmail()) {
  const headers = { origin: WEB_ORIGIN };
  await ctx.app.inject({ method: "POST", url: "/v1/auth/email-link", payload: { email }, headers });
  const text = ctx.mailer.sent.findLast((m) => m.to === email)?.text ?? "";
  const token = text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/auth/email-link/verify",
    payload: { token },
    headers,
  });
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE)?.value;
  if (!cookie) throw new Error(`Sign-in failed: ${res.statusCode} ${res.body}`);
  return { cookie, userId: res.json().id as string, email };
}

/** Sends a request as a signed-in browser on our origin. */
export function requestAs(ctx: TestContext, cookie: string | undefined) {
  return (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    ctx.app.inject({
      method,
      url,
      payload,
      headers: { origin: WEB_ORIGIN },
      cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
    });
}
