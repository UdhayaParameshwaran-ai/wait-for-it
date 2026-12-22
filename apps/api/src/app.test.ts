import { ErrorCode, problemSchema } from "@wfi/contracts";
import { ConflictError } from "@wfi/server";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { testApp } from "./test/helpers";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let app: ReturnType<typeof testApp>;

afterEach(async () => {
  await app?.close();
});

describe("request ids", () => {
  it("gives every response a new request id", async () => {
    app = testApp();
    const res = await app.inject({ method: "GET", url: "/health/live" });
    expect(res.headers["x-request-id"]).toMatch(UUID_V7);
  });

  it("keeps a safe incoming request id", async () => {
    app = testApp();
    const res = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-request-id": "abc-123-def-456" },
    });
    expect(res.headers["x-request-id"]).toBe("abc-123-def-456");
  });

  it("replaces an unsafe incoming request id", async () => {
    app = testApp();
    const res = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-request-id": "bad id\twith spaces" },
    });
    expect(res.headers["x-request-id"]).toMatch(UUID_V7);
  });
});

describe("errors use RFC 9457 problem responses", () => {
  it("answers an unknown route with NOT_FOUND", async () => {
    app = testApp();
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const problem = problemSchema.parse(res.json());
    expect(problem.code).toBe(ErrorCode.NotFound);
    expect(problem.requestId).toBe(res.headers["x-request-id"]);
  });

  it("returns an AppError's status and code", async () => {
    app = testApp();
    app.get("/conflict", async () => {
      throw new ConflictError("Already done");
    });
    const res = await app.inject({ method: "GET", url: "/conflict" });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: ErrorCode.Conflict,
      title: "Already done",
      status: 409,
    });
  });

  it("lists invalid fields for validation failures", async () => {
    app = testApp();
    app.post("/echo", { schema: { body: z.object({ email: z.email() }) } }, async () => ({
      ok: true,
    }));
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      payload: { email: "not-an-email" },
    });
    expect(res.statusCode).toBe(400);
    const problem = problemSchema.parse(res.json());
    expect(problem.code).toBe(ErrorCode.ValidationFailed);
    expect(problem.errors?.map((e) => e.field)).toEqual(["email"]);
  });

  it("rejects unknown fields when the schema is strict, as all request schemas are", async () => {
    app = testApp();
    app.post("/echo", { schema: { body: z.strictObject({ email: z.email() }) } }, async () => ({
      ok: true,
    }));
    const res = await app.inject({
      method: "POST",
      url: "/echo",
      payload: { email: "a@b.co", admin: true },
    });
    expect(res.statusCode).toBe(400);
  });

  it("hides the details of unexpected errors", async () => {
    app = testApp();
    app.get("/boom", async () => {
      throw new Error("database password is hunter2");
    });
    const res = await app.inject({ method: "GET", url: "/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: ErrorCode.Internal });
    expect(res.body).not.toContain("hunter2");
    expect(res.body).not.toContain("at ");
  });
});

describe("health", () => {
  it("reports live without touching the database", async () => {
    app = testApp({
      database: { db: undefined as never, ping: async () => Promise.reject(new Error("down")) },
    });
    const res = await app.inject({ method: "GET", url: "/health/live" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("reports ready when the database answers", async () => {
    app = testApp();
    const res = await app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("reports unavailable when the database does not answer", async () => {
    app = testApp({
      database: { db: undefined as never, ping: async () => Promise.reject(new Error("down")) },
    });
    const res = await app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: ErrorCode.ServiceUnavailable });
  });
});

describe("security", () => {
  it("sends security headers", async () => {
    app = testApp();
    const res = await app.inject({ method: "GET", url: "/health/live" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows only configured origins", async () => {
    app = testApp();
    const ok = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "http://localhost:5173" },
    });
    const other = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { origin: "https://evil.example" },
    });
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("limits requests per client", async () => {
    app = testApp({ config: { rateLimitPerMinute: 2 } });
    app.register(async (scoped) => {
      scoped.get("/limited", async () => ({ ok: true }));
    });
    await app.inject({ method: "GET", url: "/limited" });
    await app.inject({ method: "GET", url: "/limited" });
    const res = await app.inject({ method: "GET", url: "/limited" });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: ErrorCode.RateLimited });
  });

  it("counts each visitor by the address our own proxy reports", async () => {
    app = testApp({ config: { rateLimitPerMinute: 1, trustedProxies: ["10.0.0.0/8"] } });
    const from = (forwarded: string, remoteAddress = "10.0.0.5") =>
      limitedStatus({ remoteAddress, headers: { "x-forwarded-for": forwarded } });
    expect(await from("203.0.113.1")).toBe(200);
    expect(await from("203.0.113.2")).toBe(200);
    expect(await from("203.0.113.1")).toBe(429);
    // A made-up address in front of the real one changes nothing.
    expect(await from("198.51.100.7, 203.0.113.1")).toBe(429);
  });

  it("ignores a forwarded address from anyone who is not our proxy", async () => {
    app = testApp({ config: { rateLimitPerMinute: 1, trustedProxies: ["10.0.0.0/8"] } });
    const direct = (forwarded: string) =>
      limitedStatus({ remoteAddress: "203.0.113.9", headers: { "x-forwarded-for": forwarded } });
    expect(await direct("198.51.100.1")).toBe(200);
    expect(await direct("198.51.100.2")).toBe(429);
    await app.close();

    // With no proxy configured, nobody is believed.
    app = testApp({ config: { rateLimitPerMinute: 1 } });
    expect(await direct("198.51.100.1")).toBe(200);
    expect(await direct("198.51.100.2")).toBe(429);
  });

  it("never rate-limits health checks", async () => {
    app = testApp({ config: { rateLimitPerMinute: 1 } });
    await app.inject({ method: "GET", url: "/health/live" });
    const res = await app.inject({ method: "GET", url: "/health/live" });
    expect(res.statusCode).toBe(200);
  });
});

/** Calls a small rate-limited route as if from the given address. */
async function limitedStatus(options: { remoteAddress: string; headers: Record<string, string> }) {
  if (!app.hasRoute({ method: "GET", url: "/limited" }))
    app.register(async (scoped) => {
      scoped.get("/limited", async () => ({ ok: true }));
    });
  return (await app.inject({ method: "GET", url: "/limited", ...options })).statusCode;
}
