import { z } from "zod";

/** Standard base64 holding between min and max bytes. */
export function base64Bytes(min: number, max = min) {
  return z.base64().refine(
    (value) => {
      const bytes =
        (value.length * 3) / 4 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
      return bytes >= min && bytes <= max;
    },
    `Must be ${min === max ? min : `${min} to ${max}`} bytes`,
  );
}

/** Argon2id settings chosen by the browser. Floors follow OWASP guidance. */
export const kdfParamsSchema = z.strictObject({
  memoryKib: z.int().min(19_456).max(1_048_576),
  iterations: z.int().min(2).max(10),
  parallelism: z.int().min(1).max(4),
});
export type KdfParams = z.infer<typeof kdfParamsSchema>;

const wrappedKey = base64Bytes(32, 256);
/** Derived in the browser from the vault password, separately from the key that opens M. */
const passwordProof = base64Bytes(32);

export const vaultSetupRequestSchema = z.strictObject({
  kdfAlgorithm: z.literal("argon2id"),
  kdfParams: kdfParamsSchema,
  kdfSalt: base64Bytes(16, 64),
  masterKeyByPassword: wrappedKey,
  masterKeyByRecovery: wrappedKey,
  passwordProof,
  /** Derived in the browser from the recovery code; lets the server check "I still have it". */
  recoveryProof: passwordProof,
});
export type VaultSetupRequest = z.infer<typeof vaultSetupRequestSchema>;

export const vaultKeysSchema = z.object({
  kdfAlgorithm: z.literal("argon2id"),
  kdfParams: kdfParamsSchema,
  kdfSalt: z.base64(),
  masterKeyByPassword: z.base64(),
  masterKeyByRecovery: z.base64(),
  keyVersion: z.int(),
});
export type VaultKeys = z.infer<typeof vaultKeysSchema>;

export const changeVaultPasswordRequestSchema = z.strictObject({
  currentProof: passwordProof,
  /** The version the browser read; a stale one means another device changed it first. */
  keyVersion: z.int().min(1),
  kdfParams: kdfParamsSchema,
  kdfSalt: base64Bytes(16, 64),
  masterKeyByPassword: wrappedKey,
  newPasswordProof: passwordProof,
});
export type ChangeVaultPasswordRequest = z.infer<typeof changeVaultPasswordRequestSchema>;

/** Forgot the vault password: the recovery code proves who is asking, and a new password is set. */
export const resetVaultPasswordRequestSchema = z.strictObject({
  recoveryProof: passwordProof,
  keyVersion: z.int().min(1),
  kdfParams: kdfParamsSchema,
  kdfSalt: base64Bytes(16, 64),
  masterKeyByPassword: wrappedKey,
  newPasswordProof: passwordProof,
});
export type ResetVaultPasswordRequest = z.infer<typeof resetVaultPasswordRequestSchema>;

export const recoveryCheckRequestSchema = z.strictObject({ recoveryProof: passwordProof });
