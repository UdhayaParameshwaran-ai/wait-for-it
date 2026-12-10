import {
  acceptedSchema,
  authProvidersSchema,
  ErrorCode,
  meSchema,
  sessionListSchema,
  type Me,
} from "@wfi/contracts";
import { z } from "zod";
import { ApiError, apiRequest } from "./client";

const empty = z.unknown();

/** The signed-in user, or null when signed out. */
export async function fetchMe(signal?: AbortSignal): Promise<Me | null> {
  try {
    return await apiRequest("/v1/me", { schema: meSchema, signal });
  } catch (error) {
    if (error instanceof ApiError && error.code === ErrorCode.Unauthenticated) return null;
    throw error;
  }
}

export const fetchProviders = (signal?: AbortSignal) =>
  apiRequest("/v1/auth/providers", { schema: authProvidersSchema, signal });

export const requestEmailLink = (email: string) =>
  apiRequest("/v1/auth/email-link", { method: "POST", body: { email }, schema: acceptedSchema });

export const verifyEmailLink = (token: string) =>
  apiRequest("/v1/auth/email-link/verify", { method: "POST", body: { token }, schema: meSchema });

export const fetchSessions = (signal?: AbortSignal) =>
  apiRequest("/v1/sessions", { schema: sessionListSchema, signal });

export const signOut = () => apiRequest("/v1/auth/sign-out", { method: "POST", schema: empty });

export const signOutEverywhere = () =>
  apiRequest("/v1/auth/sign-out-all", { method: "POST", schema: empty });
