import { describe, expect, it } from "vitest";
import { ErrorCode } from "@wfi/contracts";
import { AppError, ConflictError, NotFoundError, ValidationError } from "./errors";

describe("AppError", () => {
  it("carries a stable code and HTTP status", () => {
    const error = new NotFoundError("Item not found");
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ErrorCode.NotFound);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Item not found");
  });

  it("allows a more specific code from the shared list, keeping the status", () => {
    const error = new ConflictError("Already used", ErrorCode.Conflict);
    expect(error.status).toBe(409);
    expect(error.code).toBe(ErrorCode.Conflict);
  });

  it("keeps field errors for validation failures", () => {
    const error = new ValidationError([{ field: "email", message: "Invalid email" }]);
    expect(error.status).toBe(400);
    expect(error.fieldErrors).toEqual([{ field: "email", message: "Invalid email" }]);
  });
});
