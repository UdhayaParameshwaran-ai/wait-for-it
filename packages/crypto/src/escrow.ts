import { concat, fromBase64, fromUtf8, utf8, type Bytes } from "./encoding";
import { CryptoError } from "./errors";
import { Algorithm, BlobKind, FORMAT_VERSION, MAGIC } from "./format";

const PREFIX = [...MAGIC, FORMAT_VERSION, BlobKind.EscrowTimeShare, Algorithm.RsaOaepSha256];
const OAEP = { name: "RSA-OAEP", hash: "SHA-256" } as const;

/** The escrow public key, published to browsers as base64 SPKI. The private half never leaves the key service. */
export function importEscrowPublicKey(spkiBase64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("spki", fromBase64(spkiBase64), OAEP, false, ["encrypt"]);
}

/**
 * The browser encrypts T for escrow itself, so the API never sees it. The item id is
 * inside the encrypted part (key services do not support OAEP labels), so a copy
 * cannot be released for a different item.
 */
export async function encryptForEscrow(
  publicKey: CryptoKey,
  timeShare: Uint8Array,
  itemId: string,
): Promise<Bytes> {
  const ciphertext = await crypto.subtle.encrypt(OAEP, publicKey, concat(timeShare, utf8(itemId)));
  return concat(new Uint8Array(PREFIX), new Uint8Array(ciphertext));
}

/** Used only by the worker through the key service; here for tests and self-hosting. */
export async function decryptFromEscrow(
  privateKey: CryptoKey,
  blob: Uint8Array,
  itemId: string,
): Promise<Bytes> {
  if (PREFIX.some((b, i) => blob[i] !== b)) throw new CryptoError("Not an escrow copy.");
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(OAEP, privateKey, blob.slice(PREFIX.length)),
    );
  } catch {
    throw new CryptoError();
  }
  if (plain.length < 32 || fromUtf8(plain.slice(32)) !== itemId) throw new CryptoError();
  return plain.slice(0, 32);
}
