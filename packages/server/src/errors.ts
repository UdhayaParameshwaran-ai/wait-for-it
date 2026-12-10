import { ErrorCode, type FieldError } from "@wfi/contracts";

/** An expected failure with a stable code. Anything else is treated as a bug. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(
    readonly fieldErrors: FieldError[],
    message = "Some fields are invalid",
  ) {
    super(message, ErrorCode.ValidationFailed, 400);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Please sign in", code: ErrorCode = ErrorCode.Unauthenticated) {
    super(message, code, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Not allowed", code: ErrorCode = ErrorCode.Forbidden) {
    super(message, code, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found", code: ErrorCode = ErrorCode.NotFound) {
    super(message, code, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code: ErrorCode = ErrorCode.Conflict) {
    super(message, code, 409);
  }
}

export class RateLimitedError extends AppError {
  constructor(message = "Too many requests, please wait and try again") {
    super(message, ErrorCode.RateLimited, 429);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Temporarily unavailable") {
    super(message, ErrorCode.ServiceUnavailable, 503);
  }
}
