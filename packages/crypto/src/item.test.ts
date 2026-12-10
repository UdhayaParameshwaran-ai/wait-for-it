import { describe, expect, it } from "vitest";
import { importAesKey } from "./aead";
import { fromBase64, randomBytes, utf8 } from "./encoding";
import { CryptoError, TooEarlyError } from "./errors";
import { decryptFromEscrow, encryptForEscrow, importEscrowPublicKey } from "./escrow";
import { lockItem, openItem } from "./item";
import { decodePayload, encodePayload } from "./payload";
import { fakeTimeLock } from "./timelock";

const unlockAt = new Date("2031-06-01T09:00:00Z");

async function escrowKeys() {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return {
    publicKey: await importEscrowPublicKey(btoa(String.fromCharCode(...spki))),
    privateKey: pair.privateKey,
  };
}

async function setup() {
  const timeLock = fakeTimeLock();
  const escrow = await escrowKeys();
  const masterKey = await importAesKey(randomBytes(32));
  const itemId = crypto.randomUUID();
  const payload = encodePayload({
    name: "bank-passwords.txt",
    type: "text/plain",
    data: utf8("PIN 4711"),
  });
  const locked = await lockItem({
    masterKey,
    itemId,
    payload,
    unlockAt,
    timeLock,
    escrowPublicKey: escrow.publicKey,
  });
  return { timeLock, escrow, masterKey, itemId, payload, locked };
}

describe("locking and opening an item", () => {
  it("opens on the date with the user's master key and the released time share", async () => {
    const { timeLock, masterKey, itemId, locked } = await setup();
    expect(timeLock.timeOfRound(locked.round).getTime()).toBeGreaterThanOrEqual(unlockAt.getTime());
    const timeShare = await timeLock.unlock(locked.round, locked.timeShareLocked, unlockAt);
    const opened = decodePayload(
      await openItem({
        masterKey,
        itemId,
        userShareWrapped: locked.userShareWrapped,
        timeShare,
        content: locked.content,
      }),
    );
    expect(opened).toMatchObject({ name: "bank-passwords.txt", type: "text/plain" });
    expect(new TextDecoder().decode(opened.data)).toBe("PIN 4711");
  });

  it("cannot be opened before the date", async () => {
    const { timeLock, locked } = await setup();
    await expect(
      timeLock.unlock(locked.round, locked.timeShareLocked, new Date(unlockAt.getTime() - 1000)),
    ).rejects.toBeInstanceOf(TooEarlyError);
  });

  it("opens through an escrow release too, as in an approved emergency", async () => {
    const { escrow, masterKey, itemId, locked } = await setup();
    const timeShare = await decryptFromEscrow(
      escrow.privateKey,
      fromBase64(locked.escrowTimeShare),
      itemId,
    );
    const opened = await openItem({
      masterKey,
      itemId,
      userShareWrapped: locked.userShareWrapped,
      timeShare,
      content: locked.content,
    });
    expect(decodePayload(opened).name).toBe("bank-passwords.txt");
  });

  it("needs both shares: the time share alone, with someone else's master key, fails", async () => {
    const { timeLock, itemId, locked } = await setup();
    const timeShare = await timeLock.unlock(locked.round, locked.timeShareLocked, unlockAt);
    const stranger = await importAesKey(randomBytes(32));
    await expect(
      openItem({
        masterKey: stranger,
        itemId,
        userShareWrapped: locked.userShareWrapped,
        timeShare,
        content: locked.content,
      }),
    ).rejects.toBeInstanceOf(CryptoError);
  });

  it("refuses content or keys moved over from another item", async () => {
    const { timeLock, masterKey, locked } = await setup();
    const timeShare = await timeLock.unlock(locked.round, locked.timeShareLocked, unlockAt);
    await expect(
      openItem({
        masterKey,
        itemId: crypto.randomUUID(),
        userShareWrapped: locked.userShareWrapped,
        timeShare,
        content: locked.content,
      }),
    ).rejects.toBeInstanceOf(CryptoError);
  });

  it("refuses an escrow copy presented for another item", async () => {
    const { escrow, locked } = await setup();
    await expect(
      decryptFromEscrow(escrow.privateKey, fromBase64(locked.escrowTimeShare), crypto.randomUUID()),
    ).rejects.toBeInstanceOf(CryptoError);
  });

  it("encrypts the escrow copy with standard RSA-OAEP SHA-256, as a managed key service expects", async () => {
    const escrow = await escrowKeys();
    const itemId = crypto.randomUUID();
    const blob = await encryptForEscrow(escrow.publicKey, randomBytes(32), itemId);
    expect(Array.from(blob.slice(0, 6))).toEqual([0x57, 0x46, 0x49, 1, 5, 2]);
    expect(blob.length).toBe(6 + 384);
  });
});
