import { importAesKey, open, seal } from "./aead";
import { fromBase64, randomBytes, toBase64, wipe } from "./encoding";
import { CryptoError, InvalidRecoveryCodeError, WrongPasswordError } from "./errors";
import { BlobKind } from "./format";
import { DEFAULT_KDF_PARAMS, deriveVaultPasswordKeys, subkey, type KdfParams } from "./kdf";
import { generateRecoveryCode, parseRecoveryCode } from "./recovery-code";

/** What the server keeps for a vault: the master key M, wrapped twice. All base64. */
export type WrappedVaultKeys = {
  kdfAlgorithm: "argon2id";
  kdfParams: KdfParams;
  kdfSalt: string;
  masterKeyByPassword: string;
  masterKeyByRecovery: string;
};

async function recoveryWrapKey(secret: Uint8Array) {
  const raw = await subkey(secret, "recovery-code/wrap");
  const key = await importAesKey(raw);
  wipe(raw);
  return key;
}

/** The proof the server checks for the recovery code. It cannot be turned into the key that wraps M. */
async function recoveryProof(secret: Uint8Array) {
  return toBase64(await subkey(secret, "recovery-code/proof"));
}

/** Opens a wrapped M and returns it as a non-extractable key; the raw bytes are wiped. */
async function unwrapMaster(wrapKey: CryptoKey, wrapped: string, kind: BlobKind) {
  const raw = await open(wrapKey, fromBase64(wrapped), kind);
  const key = await importAesKey(raw);
  wipe(raw);
  return key;
}

/**
 * Creates the master key M, wraps it with the vault password and with a new recovery
 * code, and returns what the server needs (setup) plus the code to show once.
 */
export async function createVault(password: string, params: KdfParams = DEFAULT_KDF_PARAMS) {
  const salt = randomBytes(16);
  const { wrapKey, proof } = await deriveVaultPasswordKeys(password, salt, params);
  const recovery = await generateRecoveryCode();
  const master = randomBytes(32);
  try {
    const byPassword = await seal(wrapKey, master, BlobKind.MasterKeyByPassword);
    const byRecovery = await seal(
      await recoveryWrapKey(recovery.secret),
      master,
      BlobKind.MasterKeyByRecovery,
    );
    const proofOfCode = await recoveryProof(recovery.secret);
    return {
      masterKey: await importAesKey(master),
      recoveryCode: recovery.code,
      setup: {
        kdfAlgorithm: "argon2id" as const,
        kdfParams: params,
        kdfSalt: toBase64(salt),
        masterKeyByPassword: toBase64(byPassword),
        masterKeyByRecovery: toBase64(byRecovery),
        passwordProof: toBase64(proof),
        recoveryProof: proofOfCode,
      },
    };
  } finally {
    wipe(master, recovery.secret);
  }
}

export async function unlockWithPassword(
  keys: WrappedVaultKeys,
  password: string,
): Promise<CryptoKey> {
  const { wrapKey } = await deriveVaultPasswordKeys(
    password,
    fromBase64(keys.kdfSalt),
    keys.kdfParams,
  );
  try {
    return await unwrapMaster(wrapKey, keys.masterKeyByPassword, BlobKind.MasterKeyByPassword);
  } catch (error) {
    if (error instanceof CryptoError) throw new WrongPasswordError();
    throw error;
  }
}

export async function unlockWithRecoveryCode(
  keys: WrappedVaultKeys,
  code: string,
): Promise<CryptoKey> {
  const secret = await parseRecoveryCode(code);
  try {
    return await unwrapMaster(
      await recoveryWrapKey(secret),
      keys.masterKeyByRecovery,
      BlobKind.MasterKeyByRecovery,
    );
  } catch (error) {
    if (error instanceof CryptoError)
      throw new InvalidRecoveryCodeError("That recovery code does not open this vault.");
    throw error;
  } finally {
    wipe(secret);
  }
}

/** The proof the server checks before sensitive actions. Never the password itself. */
export async function proveVaultPassword(
  keys: WrappedVaultKeys,
  password: string,
): Promise<string> {
  const { proof } = await deriveVaultPasswordKeys(
    password,
    fromBase64(keys.kdfSalt),
    keys.kdfParams,
  );
  return toBase64(proof);
}

/** Re-wraps the same M under a new password. Items are untouched; the recovery code still works. */
export async function changeVaultPassword(
  keys: WrappedVaultKeys,
  currentPassword: string,
  newPassword: string,
  params: KdfParams = DEFAULT_KDF_PARAMS,
) {
  const current = await deriveVaultPasswordKeys(
    currentPassword,
    fromBase64(keys.kdfSalt),
    keys.kdfParams,
  );
  let master: Uint8Array;
  try {
    master = await open(
      current.wrapKey,
      fromBase64(keys.masterKeyByPassword),
      BlobKind.MasterKeyByPassword,
    );
  } catch (error) {
    if (error instanceof CryptoError) throw new WrongPasswordError();
    throw error;
  }
  try {
    const salt = randomBytes(16);
    const next = await deriveVaultPasswordKeys(newPassword, salt, params);
    return {
      currentProof: toBase64(current.proof),
      kdfParams: params,
      kdfSalt: toBase64(salt),
      masterKeyByPassword: toBase64(await seal(next.wrapKey, master, BlobKind.MasterKeyByPassword)),
      newPasswordProof: toBase64(next.proof),
    };
  } finally {
    wipe(master);
  }
}

/** What the server checks when the person says they still have their recovery code. */
export async function proveRecoveryCode(code: string): Promise<string> {
  const secret = await parseRecoveryCode(code);
  try {
    return await recoveryProof(secret);
  } finally {
    wipe(secret);
  }
}

/**
 * For a forgotten vault password: the recovery code opens M, which is wrapped again under
 * a new password. Items are untouched, and the recovery code keeps working.
 */
export async function resetVaultPasswordWithRecoveryCode(
  keys: WrappedVaultKeys,
  code: string,
  newPassword: string,
  params: KdfParams = DEFAULT_KDF_PARAMS,
) {
  const secret = await parseRecoveryCode(code);
  let master: Uint8Array;
  try {
    master = await open(
      await recoveryWrapKey(secret),
      fromBase64(keys.masterKeyByRecovery),
      BlobKind.MasterKeyByRecovery,
    );
  } catch (error) {
    if (error instanceof CryptoError)
      throw new InvalidRecoveryCodeError("That recovery code does not open this vault.");
    throw error;
  }
  try {
    const salt = randomBytes(16);
    const next = await deriveVaultPasswordKeys(newPassword, salt, params);
    return {
      recoveryProof: await recoveryProof(secret),
      kdfParams: params,
      kdfSalt: toBase64(salt),
      masterKeyByPassword: toBase64(await seal(next.wrapKey, master, BlobKind.MasterKeyByPassword)),
      newPasswordProof: toBase64(next.proof),
    };
  } finally {
    wipe(master, secret);
  }
}
