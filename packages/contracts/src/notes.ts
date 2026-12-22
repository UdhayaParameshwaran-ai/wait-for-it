import { z } from "zod";
import { tokenSchema } from "./auth";
import { deletionScheduleSchema } from "./deletion";
import { escrowInputSchema, lockInputSchema } from "./vault-items";
import { base64Bytes } from "./vault-keys";

/** What a sender's browser needs before locking a note: the lock limits and the escrow public key. */
export const noteOptionsSchema = z.object({
  limits: z.object({ minLockDays: z.int(), maxLockDays: z.int() }),
  escrow: z.object({ keyId: z.string(), publicKey: z.string() }),
});
export type NoteOptions = z.infer<typeof noteOptionsSchema>;

/** Made in the sender's browser, so the message can be locked to this id before anything is sent. */
export const createNoteRequestSchema = z.strictObject({
  id: z.uuid(),
  /** The message and both names, encrypted. The server enforces its configured size limit. */
  ciphertext: base64Bytes(30, 65_536),
  /** SHA-256 of the private delete link's token. The token itself never reaches us until it is used. */
  deleteTokenHash: base64Bytes(32),
  lock: lockInputSchema,
  escrow: escrowInputSchema,
});
export type CreateNoteRequest = z.infer<typeof createNoteRequestSchema>;

export const createNoteResponseSchema = z.object({ id: z.uuid() });

const timeShareSchema = z.object({ scheme: z.string(), round: z.int(), locked: z.string() });

/** What anyone with the link sees: a countdown, then the note, then nothing. */
export const noteViewSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("locked"), unlockAt: z.iso.datetime() }),
  z.object({
    state: z.literal("open"),
    unlockAt: z.iso.datetime(),
    ciphertext: z.base64(),
    timeShare: timeShareSchema,
    /** Set only when drand was down for long after the date: the plain time share from us. */
    releasedTimeShare: z.base64().nullable(),
    openedAt: z.iso.datetime(),
    /** When the note disappears: one day after it was first opened. */
    expiresAt: z.iso.datetime(),
  }),
  /** Waiting to be deleted: closed for everyone. */
  z.object({ state: z.literal("closed") }),
]);
export type NoteView = z.infer<typeof noteViewSchema>;

/** The private delete link's token, as written in the link. */
export const noteTokenRequestSchema = z.strictObject({ deleteToken: tokenSchema });

export const noteManageSchema = z.object({
  unlockAt: z.iso.datetime(),
  openedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  /** Set while a deletion is waiting out its 7 days. */
  deletion: deletionScheduleSchema.nullable(),
});
export type NoteManage = z.infer<typeof noteManageSchema>;
