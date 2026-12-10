import { createHash, randomBytes } from "node:crypto";

/** A secret for a sign-in link or session cookie. Only the hash is ever stored. */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

/** A fast hash is enough: the token is 256 random bits, so it cannot be guessed. */
export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}
