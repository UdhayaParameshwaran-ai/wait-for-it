import { z } from "zod";

/**
 * Every error the API can return. The frontend maps each code to a message,
 * so codes are stable: add new ones, never rename or reuse them.
 */
export const ErrorCode = {
  ValidationFailed: "VALIDATION_FAILED",
  NotFound: "NOT_FOUND",
  Unauthenticated: "UNAUTHENTICATED",
  Forbidden: "FORBIDDEN",
  Conflict: "CONFLICT",
  VaultNotSetUp: "VAULT_NOT_SET_UP",
  QuotaExceeded: "QUOTA_EXCEEDED",
  RateLimited: "RATE_LIMITED",
  ServiceUnavailable: "SERVICE_UNAVAILABLE",
  Internal: "INTERNAL_ERROR",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const errorCodeSchema = z.enum(Object.values(ErrorCode) as [ErrorCode, ...ErrorCode[]]);

export const fieldErrorSchema = z.object({
  field: z.string(),
  message: z.string(),
});

/** RFC 9457 problem details, plus our stable code and the request id. */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: errorCodeSchema,
  requestId: z.string(),
  detail: z.string().optional(),
  errors: z.array(fieldErrorSchema).optional(),
});

export type Problem = z.infer<typeof problemSchema>;
export type FieldError = z.infer<typeof fieldErrorSchema>;
