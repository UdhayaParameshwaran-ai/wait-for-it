import { ApiError, messageFor } from "../api/client";

/**
 * The message for any error a screen can meet: API errors get their mapped message, and
 * errors from the crypto worker (plain errors with readable text) are shown as written.
 */
export function errorText(error: unknown): string {
  if (error instanceof Error && !(error instanceof ApiError)) return error.message;
  return messageFor(error);
}
