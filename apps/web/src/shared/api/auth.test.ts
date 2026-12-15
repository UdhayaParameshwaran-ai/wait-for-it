import { ErrorCode } from "@wfi/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchMe } from "./auth";

afterEach(() => vi.restoreAllMocks());

function respond(status: number, body: unknown, type = "application/json") {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { "content-type": type } }),
  );
}

describe("fetchMe", () => {
  it("returns the signed-in user", async () => {
    const me = {
      id: "0190a5b2-0000-7000-8000-000000000000",
      email: "a@b.co",
      role: "user",
      vaultSetUp: false,
      isReviewer: false,
      recoveryCheckDue: false,
    };
    respond(200, me);
    await expect(fetchMe()).resolves.toEqual(me);
  });

  it("returns null when signed out, instead of failing", async () => {
    respond(
      401,
      {
        type: "x",
        title: "Please sign in.",
        status: 401,
        code: ErrorCode.Unauthenticated,
        requestId: "req-1",
      },
      "application/problem+json",
    );
    await expect(fetchMe()).resolves.toBeNull();
  });

  it("still fails for other errors", async () => {
    respond(
      503,
      { type: "x", title: "Down", status: 503, code: ErrorCode.ServiceUnavailable, requestId: "r" },
      "application/problem+json",
    );
    await expect(fetchMe()).rejects.toMatchObject({ code: ErrorCode.ServiceUnavailable });
  });
});
