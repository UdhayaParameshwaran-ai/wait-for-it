import { z } from "zod";
import { deletionScheduleSchema } from "./deletion";
import { base64Bytes } from "./vault-keys";

/** What the browser needs before locking: the limits, and the key that protects our spare copy of T. */
export const lockOptionsSchema = z.object({
  limits: z.object({
    maxFileBytes: z.int(),
    quotaBytes: z.int(),
    usedBytes: z.int(),
    minLockDays: z.int(),
    maxLockDays: z.int(),
  }),
  escrow: z.object({ keyId: z.string(), publicKey: z.string() }),
});
export type LockOptions = z.infer<typeof lockOptionsSchema>;

/** Step 1: reserve space for the encrypted file and get a link to upload it. */
export const createItemRequestSchema = z.strictObject({
  sizeBytes: z.int().positive(),
});
export const createItemResponseSchema = z.object({
  id: z.uuid(),
  uploadUrl: z.string(),
  uploadExpiresAt: z.iso.datetime(),
});

/** The time-locked share of the content key, and the unlock moment it was locked to. */
export const lockInputSchema = z.strictObject({
  scheme: z.literal("drand-quicknet"),
  round: z.int().positive(),
  unlockAt: z.iso.datetime(),
  timeShareLocked: z.string().min(1).max(8192),
});

/** Our spare copy of the time share, encrypted in the browser to the escrow key. */
export const escrowInputSchema = z.strictObject({
  keyId: z.string().min(1).max(100),
  timeShare: base64Bytes(256, 600),
});

/** Step 2: after the upload, record the lock. From here the item cannot change. */
export const commitItemRequestSchema = z.strictObject({
  encryptedMeta: base64Bytes(30, 1024),
  userShareWrapped: base64Bytes(66),
  contentSha256: base64Bytes(32),
  lock: lockInputSchema,
  escrow: escrowInputSchema,
});
export type CommitItemRequest = z.infer<typeof commitItemRequestSchema>;

export const vaultItemSchema = z.object({
  id: z.uuid(),
  status: z.enum(["locked", "deletion_pending"]),
  sizeBytes: z.int(),
  encryptedMeta: z.string(),
  lockedAt: z.iso.datetime(),
  unlockAt: z.iso.datetime(),
  /** Set while a deletion is waiting out its 7 days. */
  deletion: deletionScheduleSchema.nullable(),
});
export type VaultItem = z.infer<typeof vaultItemSchema>;

export const vaultItemListSchema = z.object({ items: z.array(vaultItemSchema) });

/** Everything needed to open the item, or to build an export file. */
export const vaultItemDetailSchema = vaultItemSchema.extend({
  userShareWrapped: z.string(),
  timeShare: z.object({
    scheme: z.string(),
    round: z.int(),
    locked: z.string(),
    /** True once we have released it ourselves: get it from the time-share endpoint, not drand. */
    released: z.boolean(),
  }),
});
export type VaultItemDetail = z.infer<typeof vaultItemDetailSchema>;

/** Deleting needs the vault password again; the browser sends only the proof derived from it. */
export const deleteItemRequestSchema = z.strictObject({ passwordProof: base64Bytes(32) });

export type DeleteItemRequest = z.infer<typeof deleteItemRequestSchema>;

export const contentLinkSchema = z.object({ url: z.string() });
