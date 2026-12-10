import { describe, expect, it } from "vitest";
import { importAesKey, sealedSize } from "./aead";
import { randomBytes, sha256, toBase64, utf8 } from "./encoding";
import { CryptoError } from "./errors";
import { lockItem } from "./item";
import { openItemMeta, sealItemMeta } from "./item-meta";
import { fakeTimeLock } from "./timelock";

const masterKey = () => importAesKey(randomBytes(32));
const ITEM = "0193a000-0000-7000-8000-000000000001";

describe("item meta", () => {
  it("round-trips the title and kind under the master key", async () => {
    const m = await masterKey();
    const sealed = await sealItemMeta(m, ITEM, { title: "Instagram", kind: "password" });
    expect(await openItemMeta(m, ITEM, sealed)).toEqual({ title: "Instagram", kind: "password" });
  });

  it("is bound to its item, so it cannot be moved onto another", async () => {
    const m = await masterKey();
    const sealed = await sealItemMeta(m, ITEM, { title: "Diary", kind: "text" });
    await expect(openItemMeta(m, ITEM.replace(/1$/, "2"), sealed)).rejects.toThrow(CryptoError);
  });

  it("refuses titles that are empty or too long", async () => {
    const m = await masterKey();
    await expect(sealItemMeta(m, ITEM, { title: " ", kind: "file" })).rejects.toThrow(/title/i);
    await expect(sealItemMeta(m, ITEM, { title: "x".repeat(101), kind: "file" })).rejects.toThrow(
      /title/i,
    );
  });
});

describe("sealedSize", () => {
  it("predicts the encrypted size before encrypting, so the upload link can be made first", async () => {
    for (const n of [0, 1, 1000, 65_537]) {
      const { content } = await lockItem({
        masterKey: await masterKey(),
        itemId: ITEM,
        payload: new Uint8Array(n),
        unlockAt: new Date(Date.now() + 86_400_000),
        timeLock: fakeTimeLock(),
        escrowPublicKey: await testEscrowKey(),
      });
      expect(content.length).toBe(sealedSize(n));
    }
  });
});

describe("sha256", () => {
  it("matches the FIPS 180-2 'abc' vector", async () => {
    expect(toBase64(await sha256(utf8("abc")))).toBe(
      "ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=",
    );
  });
});

async function testEscrowKey() {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
  return pair.publicKey;
}
