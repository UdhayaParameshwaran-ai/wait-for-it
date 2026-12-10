import { argon2id as argon2idWasm } from "hash-wasm";
import { importAesKey } from "./aead";
import { bytes, utf8, wipe, type Bytes } from "./encoding";

export type KdfParams = { memoryKib: number; iterations: number; parallelism: number };

/** For new vault passwords: 64 MiB, 3 passes, 1 lane. Stored per user so it can rise later. */
export const DEFAULT_KDF_PARAMS: KdfParams = { memoryKib: 65_536, iterations: 3, parallelism: 1 };
/** The lowest settings the server accepts; fast enough for tests. */
export const TEST_KDF_PARAMS: KdfParams = { memoryKib: 19_456, iterations: 2, parallelism: 1 };

export async function argon2id(
  password: Uint8Array,
  salt: Uint8Array,
  params: KdfParams,
): Promise<Bytes> {
  const out = await argon2idWasm({
    password,
    salt,
    memorySize: params.memoryKib,
    iterations: params.iterations,
    parallelism: params.parallelism,
    hashLength: 32,
    outputType: "binary",
  });
  return bytes(out);
}

/** HKDF-SHA-256 (RFC 5869). */
export async function hkdf(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", new Uint8Array(ikm), "HKDF", false, [
    "deriveBits",
  ]);
  const out = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(salt), info: new Uint8Array(info) },
    key,
    length * 8,
  );
  return new Uint8Array(out);
}

/** Separate keys from one secret, so learning one says nothing about another. */
export const subkey = (secret: Uint8Array, label: string) =>
  hkdf(secret, new Uint8Array(), utf8(`wfi/v1/${label}`), 32);

/**
 * From the vault password: a key that wraps the master key, and a proof the server can
 * check for sensitive actions. The proof cannot be turned into the wrapping key.
 */
export async function deriveVaultPasswordKeys(
  password: string,
  salt: Uint8Array,
  params: KdfParams,
) {
  const root = await argon2id(utf8(password.normalize("NFC")), salt, params);
  const wrapBytes = await subkey(root, "vault-password/wrap");
  const proof = await subkey(root, "vault-password/proof");
  const wrapKey = await importAesKey(wrapBytes);
  wipe(root, wrapBytes);
  return { wrapKey, proof };
}
