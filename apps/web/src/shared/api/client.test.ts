import { ErrorCode, healthSchema } from "@wfi/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, messageFor } from "./client";

function respond(status: number, body: unknown, contentType = "application/json") {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": contentType },
    }),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("apiRequest", () => {
  it("returns the parsed body of a successful response", async () => {
    respond(200, { status: "ok" });
    await expect(apiRequest("/health/live", { schema: healthSchema })).resolves.toEqual({
      status: "ok",
    });
  });

  it("sends JSON bodies with the session cookie", async () => {
    const fetch = respond(200, { status: "ok" });
    await apiRequest("/v1/things", { method: "POST", body: { a: 1 }, schema: healthSchema });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("/v1/things");
    expect(init).toMatchObject({ method: "POST", credentials: "same-origin", body: '{"a":1}' });
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
  });

  it("turns a problem response into an ApiError with its code, request id and field errors", async () => {
    respond(
      400,
      {
        type: "urn:waitforit:error:validation-failed",
        title: "Some fields are invalid",
        status: 400,
        code: ErrorCode.ValidationFailed,
        requestId: "req-12345678",
        errors: [{ field: "email", message: "Invalid email" }],
      },
      "application/problem+json",
    );
    const error = await apiRequest("/v1/x", { schema: healthSchema }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: ErrorCode.ValidationFailed,
      requestId: "req-12345678",
      fieldErrors: [{ field: "email", message: "Invalid email" }],
    });
  });

  it("treats a response that is not a problem as the service being unavailable", async () => {
    respond(502, "<html>Bad gateway</html>", "text/html");
    await expect(apiRequest("/v1/x", { schema: healthSchema })).rejects.toMatchObject({
      status: 502,
      code: ErrorCode.ServiceUnavailable,
    });
  });

  it("reports a network failure as the service being unavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(apiRequest("/v1/x", { schema: healthSchema })).rejects.toMatchObject({
      status: 0,
      code: ErrorCode.ServiceUnavailable,
    });
  });

  it("refuses a successful response that does not match the expected shape", async () => {
    respond(200, { status: "sideways" });
    await expect(apiRequest("/health/live", { schema: healthSchema })).rejects.toMatchObject({
      code: ErrorCode.Internal,
    });
  });
});

describe("messageFor", () => {
  it("gives a plain message for each known code", () => {
    expect(messageFor(new ApiError(429, ErrorCode.RateLimited))).toMatch(/too many/i);
    expect(messageFor(new ApiError(0, ErrorCode.ServiceUnavailable))).toMatch(
      /can't reach|try again/i,
    );
  });

  it("uses the server's own words where they are written for people", () => {
    expect(
      messageFor(
        new ApiError(409, ErrorCode.QuotaExceeded, "r", [], "This would go over your 100 MB."),
      ),
    ).toBe("This would go over your 100 MB.");
    expect(
      messageFor(
        new ApiError(400, ErrorCode.ValidationFailed, "r", [
          { field: "lock.unlockAt", message: "Choose a date in the future." },
        ]),
      ),
    ).toBe("Choose a date in the future.");
  });

  it("gives a generic message for anything else", () => {
    expect(messageFor(new Error("boom"))).toMatch(/something went wrong/i);
  });
});
