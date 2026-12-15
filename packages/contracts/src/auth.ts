import { z } from "zod";

/** Sign-in and session tokens: 32 random bytes, base64url. */
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid token");

export const emailLinkRequestSchema = z.strictObject({
  email: z.email().max(254),
});

export const verifyEmailLinkRequestSchema = z.strictObject({
  token: tokenSchema,
});

export const acceptedSchema = z.object({ ok: z.literal(true) });

export const meSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.enum(["user", "owner"]),
  /** May answer emergency requests (a configured list, not a role you can ask for). */
  isReviewer: z.boolean(),
  vaultSetUp: z.boolean(),
  recoveryCheckDue: z.boolean(),
});
export type Me = z.infer<typeof meSchema>;

export const sessionSchema = z.object({
  id: z.uuid(),
  deviceLabel: z.string(),
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionSchema>;

export const sessionListSchema = z.object({ sessions: z.array(sessionSchema) });

export const authProvidersSchema = z.object({ google: z.boolean() });
