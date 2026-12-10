/** Bytes backed by a plain ArrayBuffer, as Web Crypto expects. */
export type Bytes = Uint8Array<ArrayBuffer>;

export const bytes = (data: ArrayLike<number> | ArrayBufferLike): Bytes =>
  new Uint8Array(data as ArrayLike<number>) as Bytes;

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;
export const fromUtf8 = (data: Uint8Array): string =>
  new TextDecoder("utf-8", { fatal: true }).decode(data);

export const toHex = (data: Uint8Array) =>
  Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
export function fromHex(hex: string): Bytes {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error("Invalid hex");
  return bytes(
    Array.from({ length: hex.length / 2 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16)),
  );
}

export function toBase64(data: Uint8Array): string {
  let binary = "";
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary);
}
export function fromBase64(text: string): Bytes {
  const binary = atob(text);
  return bytes(Array.from(binary, (c) => c.charCodeAt(0)));
}

/** Overwrites secret bytes once they are no longer needed. */
export function wipe(...arrays: Uint8Array[]) {
  for (const array of arrays) array.fill(0);
}

export async function sha256(data: Uint8Array): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data)));
}
