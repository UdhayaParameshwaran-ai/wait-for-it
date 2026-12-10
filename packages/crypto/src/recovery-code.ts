import { bytes, randomBytes, type Bytes } from "./encoding";
import { InvalidRecoveryCodeError } from "./errors";

/** Crockford base32: no I, L, O or U, so the code is hard to misread. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DATA_CHARS = 26; // 128 bits need 26 characters of 5 bits
const CHECK_CHARS = 2; // 10 bits of SHA-256 catch almost every typo

async function checksum(secret: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(secret)));
  const bits = (digest[0]! << 2) | (digest[1]! >> 6);
  return ALPHABET[bits >> 5]! + ALPHABET[bits & 31]!;
}

export async function encodeRecoveryCode(secret: Uint8Array): Promise<string> {
  if (secret.length !== 16) throw new Error("A recovery code holds 16 bytes");
  let n = BigInt(`0x${Array.from(secret, (b) => b.toString(16).padStart(2, "0")).join("")}`);
  let data = "";
  for (let i = 0; i < DATA_CHARS; i++) {
    data = ALPHABET[Number(n & 31n)]! + data;
    n >>= 5n;
  }
  const chars = data + (await checksum(secret));
  return chars.match(/.{4}/g)!.join("-");
}

/** A new code, shown to the person once. Only they keep it. */
export async function generateRecoveryCode() {
  const secret = randomBytes(16);
  return { secret, code: await encodeRecoveryCode(secret) };
}

/** Reads a typed code, forgiving case, spaces, dashes and look-alike letters. */
export async function parseRecoveryCode(input: string): Promise<Bytes> {
  const chars = input.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  if (chars.length !== DATA_CHARS + CHECK_CHARS || [...chars].some((c) => !ALPHABET.includes(c))) {
    throw new InvalidRecoveryCodeError();
  }
  let n = 0n;
  for (const c of chars.slice(0, DATA_CHARS)) n = (n << 5n) | BigInt(ALPHABET.indexOf(c));
  if (n >> 128n !== 0n) throw new InvalidRecoveryCodeError();
  const secret = bytes(
    Array.from({ length: 16 }, (_, i) => Number((n >> BigInt(8 * (15 - i))) & 0xffn)),
  );
  if ((await checksum(secret)) !== chars.slice(DATA_CHARS)) throw new InvalidRecoveryCodeError();
  return secret;
}
