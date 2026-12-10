import { concat, randomBytes, type Bytes } from "./encoding";
import { CryptoError } from "./errors";
import {
  Algorithm,
  FORMAT_VERSION,
  HEADER_LENGTH,
  MAGIC,
  NONCE_LENGTH,
  type BlobKind,
} from "./format";

const TAG_LENGTH = 16;

/** Imports 32 raw bytes as a non-extractable AES-256-GCM key. */
export function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new Uint8Array(raw), { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function header(kind: BlobKind, nonce: Uint8Array): Bytes {
  return concat(new Uint8Array([...MAGIC, FORMAT_VERSION, kind, Algorithm.Aes256Gcm]), nonce);
}

export async function seal(
  key: CryptoKey,
  plaintext: Uint8Array,
  kind: BlobKind,
  context = new Uint8Array(),
) {
  const nonce = randomBytes(NONCE_LENGTH);
  const head = header(kind, nonce);
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: nonce,
      additionalData: concat(head, context),
      tagLength: TAG_LENGTH * 8,
    },
    key,
    new Uint8Array(plaintext),
  );
  return concat(head, new Uint8Array(ciphertext));
}

/** The size of seal()'s output for a plaintext of n bytes. */
export const sealedSize = (n: number) => HEADER_LENGTH + n + TAG_LENGTH;

/** Reads a blob's header without decrypting it. */
export function readHeader(blob: Uint8Array) {
  if (blob.length < HEADER_LENGTH + TAG_LENGTH || MAGIC.some((b, i) => blob[i] !== b)) {
    throw new CryptoError("Not a Wait For It encrypted blob.");
  }
  const version = blob[3]!;
  if (version !== FORMAT_VERSION) {
    throw new CryptoError(
      `Unsupported format version ${version}. A newer version of Wait For It is needed.`,
    );
  }
  return { kind: blob[4]!, algorithm: blob[5]!, nonce: blob.slice(6, HEADER_LENGTH) };
}

export async function open(
  key: CryptoKey,
  blob: Uint8Array,
  kind: BlobKind,
  context = new Uint8Array(),
) {
  const head = readHeader(blob);
  if (head.kind !== kind || head.algorithm !== Algorithm.Aes256Gcm) throw new CryptoError();
  try {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: head.nonce,
        additionalData: concat(blob.slice(0, HEADER_LENGTH), context),
        tagLength: TAG_LENGTH * 8,
      },
      key,
      blob.slice(HEADER_LENGTH),
    );
    return new Uint8Array(plaintext);
  } catch {
    throw new CryptoError();
  }
}
