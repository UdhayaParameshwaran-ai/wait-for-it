import { ErrorCode, problemSchema, type FieldError } from "@wfi/contracts";
import type { z } from "zod";

/** Every failed API call becomes one of these, so screens handle a single error type. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    readonly requestId?: string,
    readonly fieldErrors: FieldError[] = [],
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

type RequestOptions<T> = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema: z.ZodType<T>;
  signal?: AbortSignal;
};

export async function apiRequest<T>(path: string, options: RequestOptions<T>): Promise<T> {
  const headers = new Headers({ accept: "application/json" });
  if (options.body !== undefined) headers.set("content-type", "application/json");

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch {
    throw new ApiError(0, ErrorCode.ServiceUnavailable);
  }

  const body: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const problem = problemSchema.safeParse(body);
    if (problem.success) {
      const p = problem.data;
      throw new ApiError(p.status, p.code, p.requestId, p.errors ?? [], p.title);
    }
    throw new ApiError(response.status, ErrorCode.ServiceUnavailable);
  }

  const parsed = options.schema.safeParse(body);
  if (!parsed.success) throw new ApiError(response.status, ErrorCode.Internal);
  return parsed.data;
}

const messages: Partial<Record<ErrorCode, string>> = {
  [ErrorCode.ValidationFailed]: "Please check the highlighted fields.",
  [ErrorCode.Unauthenticated]: "Please sign in to continue.",
  [ErrorCode.Forbidden]: "You don't have access to this.",
  [ErrorCode.NotFound]: "We couldn't find that.",
  [ErrorCode.Conflict]: "That has already changed. Refresh and try again.",
  [ErrorCode.RateLimited]: "Too many attempts. Wait a minute and try again.",
  [ErrorCode.ServiceUnavailable]: "We can't reach Wait For It right now. Try again in a moment.",
  [ErrorCode.VaultNotSetUp]: "Set up your vault first.",
};

/** Codes whose server message is written for the person reading it. */
const serverWorded = new Set<ErrorCode>([
  ErrorCode.Conflict,
  ErrorCode.QuotaExceeded,
  ErrorCode.Forbidden,
]);

/** The message to show a person for any error thrown while talking to the API. */
export function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === ErrorCode.ValidationFailed && error.fieldErrors[0])
      return error.fieldErrors[0].message;
    if (serverWorded.has(error.code) && error.message !== error.code) return error.message;
    return messages[error.code] ?? "Something went wrong. Try again.";
  }
  return "Something went wrong. Try again.";
}
