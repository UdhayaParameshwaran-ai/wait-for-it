import { createDecipheriv, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { importAesKey, open, seal } from "./aead";
import { CryptoError } from "./errors";
import { BlobKind, HEADER_LENGTH } from "./format";

const raw = () => new Uint8Array(randomBytes(32));
const text = (s: string) => new TextEncoder().encode(s);

describe("seal and open", () => {
  it("round-trips data bound to a kind and context", async () => {
    const key = await importAesKey(raw());
    const blob = await seal(key, text("hello"), BlobKind.Content, text("item-1"));
    expect(new TextDecoder().decode(await open(key, blob, BlobKind.Content, text("item-1")))).toBe(
      "hello",
    );
  });

  it("starts every blob with the format header: WFI, version 1, kind, AES-256-GCM", async () => {
    const key = await importAesKey(raw());
    const blob = await seal(key, text("x"), BlobKind.UserShare);
    expect(Array.from(blob.slice(0, 6))).toEqual([0x57, 0x46, 0x49, 1, BlobKind.UserShare, 1]);
    expect(blob.length).toBe(HEADER_LENGTH + 1 + 16);
  });

  it("uses a fresh nonce every time", async () => {
    const key = await importAesKey(raw());
    const a = await seal(key, text("same"), BlobKind.Content);
    const b = await seal(key, text("same"), BlobKind.Content);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it("is standard AES-256-GCM with the header as associated data", async () => {
    const keyBytes = raw();
    const blob = await seal(
      await importAesKey(keyBytes),
      text("interop"),
      BlobKind.Content,
      text("ctx"),
    );
    const header = blob.slice(0, HEADER_LENGTH);
    const nonce = blob.slice(6, HEADER_LENGTH);
    const body = blob.slice(HEADER_LENGTH, -16);
    const tag = blob.slice(-16);
    const decipher = createDecipheriv("aes-256-gcm", keyBytes, nonce);
    decipher.setAAD(Buffer.concat([header, text("ctx")]));
    decipher.setAuthTag(tag);
    expect(Buffer.concat([decipher.update(body), decipher.final()]).toString()).toBe("interop");
  });

  it("refuses the wrong key, kind or context, and any changed byte", async () => {
    const key = await importAesKey(raw());
    const blob = await seal(key, text("secret"), BlobKind.Content, text("item-1"));
    const otherKey = await importAesKey(raw());
    const attempts = [
      () => open(otherKey, blob, BlobKind.Content, text("item-1")),
      () => open(key, blob, BlobKind.UserShare, text("item-1")),
      () => open(key, blob, BlobKind.Content, text("item-2")),
    ];
    for (let i = 0; i < blob.length; i += 7) {
      const tampered = blob.slice();
      tampered[i]! ^= 1;
      attempts.push(() => open(key, tampered, BlobKind.Content, text("item-1")));
    }
    for (const attempt of attempts) await expect(attempt()).rejects.toBeInstanceOf(CryptoError);
  });

  it("names an unsupported format version instead of failing silently", async () => {
    const key = await importAesKey(raw());
    const blob = await seal(key, text("x"), BlobKind.Content);
    blob[3] = 9;
    await expect(open(key, blob, BlobKind.Content)).rejects.toThrow(/format version 9/);
  });
});
