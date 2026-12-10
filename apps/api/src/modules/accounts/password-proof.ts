import { hash, verify, type Algorithm } from "@node-rs/argon2";

/**
 * The browser sends a proof derived from the vault password (never the password, never
 * the key that opens the vault). We keep a slow hash of it, so a database leak does not
 * let anyone pass the check. The proof is already a slow Argon2id result, so moderate
 * server settings are enough. The proof is hashed as its base64 text: the library
 * expects text, and raw random bytes are rarely valid UTF-8.
 */
/** Algorithm.Argon2id; a const enum, which this build setup cannot import as a value. */
const ARGON2ID = 2 as Algorithm;
const options = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export async function hashProof(proofBase64: string): Promise<Buffer> {
  return Buffer.from(await hash(proofBase64, options));
}

export async function proofMatches(storedHash: Buffer, proofBase64: string): Promise<boolean> {
  try {
    return await verify(storedHash.toString(), proofBase64);
  } catch {
    return false;
  }
}
