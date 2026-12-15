import { describe, expect, it } from "vitest";
import { fromBase64, randomBytes } from "./encoding";
import { CryptoError, TooEarlyError } from "./errors";
import { decryptFromEscrow, importEscrowPublicKey } from "./escrow";
import {
  createDeleteToken,
  decodeNoteKey,
  encodeNoteKey,
  hashDeleteToken,
  lockNote,
  MAX_NOTE_CHARS,
  openNote,
} from "./note";
import { fakeTimeLock } from "./timelock";

const unlockAt = new Date("2031-06-01T09:00:00Z");
const note = { message: "Happy anniversary. Look under the bed.", from: "Asha", to: "Ravi" };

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

async function locked() {
  const timeLock = fakeTimeLock();
  const escrow = await escrowKeys();
  const noteId = crypto.randomUUID();
  const result = await lockNote({
    noteId,
    note,
    unlockAt,
    timeLock,
    escrowPublicKey: escrow.publicKey,
  });
  return { timeLock, escrow, noteId, result };
}

describe("a note", () => {
  it("opens with the key from the link and the time share, and keeps the names inside", async () => {
    const { timeLock, noteId, result } = await locked();
    const timeShare = await timeLock.unlock(result.round, result.timeShareLocked, unlockAt);
    expect(
      await openNote({
        noteId,
        userShare: result.userShare,
        timeShare,
        ciphertext: result.ciphertext,
      }),
    ).toEqual(note);
    const text = new TextDecoder("latin1").decode(result.ciphertext);
    expect(text).not.toContain("Asha");
    expect(text).not.toContain("anniversary");
  });

  it("cannot be opened before its time, even with the key from the link", async () => {
    const { timeLock, result } = await locked();
    await expect(
      timeLock.unlock(result.round, result.timeShareLocked, new Date(unlockAt.getTime() - 1000)),
    ).rejects.toBeInstanceOf(TooEarlyError);
  });

  it("is useless without the key from the link, or on a different note", async () => {
    const { timeLock, noteId, result } = await locked();
    const timeShare = await timeLock.unlock(result.round, result.timeShareLocked, unlockAt);
    const base = { timeShare, ciphertext: result.ciphertext };
    await expect(openNote({ ...base, noteId, userShare: randomBytes(32) })).rejects.toBeInstanceOf(
      CryptoError,
    );
    await expect(
      openNote({ ...base, noteId: crypto.randomUUID(), userShare: result.userShare }),
    ).rejects.toBeInstanceOf(CryptoError);
  });

  it("keeps a spare copy of the time share that only the escrow key opens, bound to this note", async () => {
    const { timeLock, escrow, noteId, result } = await locked();
    const spare = fromBase64(result.escrowTimeShare);
    const recovered = await decryptFromEscrow(escrow.privateKey, spare, noteId);
    expect(recovered).toEqual(
      await timeLock.unlock(result.round, result.timeShareLocked, unlockAt),
    );
    await expect(
      decryptFromEscrow(escrow.privateKey, spare, crypto.randomUUID()),
    ).rejects.toBeInstanceOf(CryptoError);
  });

  it("refuses messages that are empty or too long", async () => {
    const { timeLock, escrow } = await locked();
    const base = {
      noteId: crypto.randomUUID(),
      unlockAt,
      timeLock,
      escrowPublicKey: escrow.publicKey,
    };
    await expect(lockNote({ ...base, note: { ...note, message: "  " } })).rejects.toThrow(
      /message/i,
    );
    await expect(
      lockNote({ ...base, note: { ...note, message: "x".repeat(MAX_NOTE_CHARS + 1) } }),
    ).rejects.toThrow(/message/i);
    await expect(lockNote({ ...base, note: { ...note, from: "x".repeat(61) } })).rejects.toThrow(
      /name/i,
    );
  });
});

describe("the link key", () => {
  it("round-trips as URL-safe text of 43 characters", () => {
    const key = randomBytes(32);
    const text = encodeNoteKey(key);
    expect(text).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(decodeNoteKey(text)).toEqual(key);
  });

  it("refuses text that is not a key", () => {
    for (const bad of ["", "short", "x".repeat(44), `${"A".repeat(42)}!`]) {
      expect(() => decodeNoteKey(bad)).toThrow(CryptoError);
    }
  });
});

describe("the delete token", () => {
  it("is random, and only its hash is meant to be stored", async () => {
    const a = createDeleteToken();
    const b = createDeleteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    const hash = await hashDeleteToken(a);
    expect(fromBase64(hash)).toHaveLength(32);
    expect(hash).not.toContain(a);
    expect(await hashDeleteToken(a)).toBe(hash);
    expect(await hashDeleteToken(b)).not.toBe(hash);
  });
});
