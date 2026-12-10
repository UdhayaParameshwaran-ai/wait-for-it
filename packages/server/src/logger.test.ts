import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, REDACTED_PATHS } from "./logger";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { lines, stream };
}

describe("createLogger", () => {
  it("writes one JSON object per line", () => {
    const { lines, stream } = capture();
    createLogger({ level: "info", name: "test" }, stream).info({ requestId: "r1" }, "hello");
    const entry = JSON.parse(lines[0] ?? "{}");
    expect(entry).toMatchObject({ msg: "hello", requestId: "r1", name: "test", level: "info" });
  });

  it("never writes secrets such as passwords, tokens, cookies or email addresses", () => {
    const { lines, stream } = capture();
    createLogger({ level: "info", name: "test" }, stream).info(
      {
        password: "p1",
        token: "t1",
        email: "a@b.c",
        req: { headers: { cookie: "session=s1", authorization: "Bearer x" } },
        body: { vaultPassword: "v1" },
      },
      "attempt",
    );
    const line = lines[0] ?? "";
    for (const secret of ["p1", "t1", "a@b.c", "session=s1", "Bearer x", "v1"]) {
      expect(line).not.toContain(secret);
    }
  });

  it("redacts request bodies entirely", () => {
    expect(REDACTED_PATHS).toContain("body");
  });
});
