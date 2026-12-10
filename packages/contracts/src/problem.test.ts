import { describe, expect, it } from "vitest";
import { ErrorCode, problemSchema } from "./index";

describe("problemSchema", () => {
  it("accepts an RFC 9457 problem with our code and request id", () => {
    const problem = {
      type: "https://waitforit.app/errors/not-found",
      title: "Not found",
      status: 404,
      code: ErrorCode.NotFound,
      requestId: "01JF6Z0000000000000000000",
    };
    expect(problemSchema.parse(problem)).toEqual(problem);
  });

  it("accepts field errors on validation problems", () => {
    const parsed = problemSchema.parse({
      type: "https://waitforit.app/errors/validation-failed",
      title: "Some fields are invalid",
      status: 400,
      code: ErrorCode.ValidationFailed,
      requestId: "r1",
      errors: [{ field: "email", message: "Invalid email" }],
    });
    expect(parsed.errors).toHaveLength(1);
  });

  it("rejects an unknown error code", () => {
    expect(() =>
      problemSchema.parse({ type: "x", title: "x", status: 400, code: "MADE_UP", requestId: "r1" }),
    ).toThrow();
  });
});
