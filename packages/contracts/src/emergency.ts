import { z } from "zod";
import { base64Bytes } from "./vault-keys";

/** The valid reasons are configuration, so the owner can change them without a release. */
export const emergencyReasonSchema = z.object({ id: z.string(), label: z.string() });

export const emergencyOptionsSchema = z.object({
  reasons: z.array(emergencyReasonSchema),
  /** Hours between an approval and the release, during which the owner can still cancel. */
  waitHours: z.number(),
  /** Hours within which a request gets an answer. */
  answerHours: z.number(),
  maxMessageChars: z.int(),
});
export type EmergencyOptions = z.infer<typeof emergencyOptionsSchema>;

const messageText = (max: number) => z.string().trim().min(1, "Write a message.").max(max);

/** Asking needs the vault password again: this is the most serious thing the vault can do. */
export const createEmergencyRequestSchema = z.strictObject({
  passwordProof: base64Bytes(32),
  reasonCategory: z.string().min(1).max(60),
  message: messageText(4000),
});
export type CreateEmergencyRequest = z.infer<typeof createEmergencyRequestSchema>;

export const emergencyMessageRequestSchema = z.strictObject({ message: messageText(4000) });

export const emergencyStatusSchema = z.enum([
  "submitted",
  "in_review",
  "approved",
  "refused",
  "cancelled",
  "released",
]);

export const emergencyMessageSchema = z.object({
  author: z.enum(["user", "reviewer", "ai"]),
  body: z.string(),
  createdAt: z.iso.datetime(),
});

export const emergencyRequestViewSchema = z.object({
  id: z.uuid(),
  status: emergencyStatusSchema,
  reasonCategory: z.string(),
  createdAt: z.iso.datetime(),
  answerDueAt: z.iso.datetime(),
  /** When the release happens if nobody cancels. */
  releaseAt: z.iso.datetime().nullable(),
  decidedAt: z.iso.datetime().nullable(),
  messages: z.array(emergencyMessageSchema),
});
export type EmergencyRequestView = z.infer<typeof emergencyRequestViewSchema>;

/** The latest request for an item, or none. */
export const itemEmergencySchema = z.object({ request: emergencyRequestViewSchema.nullable() });

/** T in plain form, handed over only after an approved release. */
export const timeShareReleaseSchema = z.object({ timeShare: z.string() });

// The reviewer's side.

export const reviewQueueSchema = z.object({
  requests: z.array(
    z.object({
      id: z.uuid(),
      status: emergencyStatusSchema,
      reasonCategory: z.string(),
      createdAt: z.iso.datetime(),
      answerDueAt: z.iso.datetime(),
      overdue: z.boolean(),
    }),
  ),
});

/** What a reviewer sees: the conversation and the dates, never the item or its owner's details. */
export const reviewDetailSchema = emergencyRequestViewSchema.extend({
  answerDueAt: z.iso.datetime(),
  itemLockedAt: z.iso.datetime(),
  itemUnlockAt: z.iso.datetime(),
});
export type ReviewDetail = z.infer<typeof reviewDetailSchema>;

export const reviewDecisionRequestSchema = z.strictObject({
  decision: z.enum(["approve", "refuse"]),
  note: z.string().trim().max(2000).optional(),
});
