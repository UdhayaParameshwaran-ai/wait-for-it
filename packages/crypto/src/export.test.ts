import { describe, expect, it } from "vitest";
import { fromUtf8, utf8 } from "./encoding";
import { CryptoError, TooEarlyError, WrongPasswordError } from "./errors";
import { createExport, openExport, parseExport } from "./export";
import { importEscrowPublicKey } from "./escrow";
import { lockItem } from "./item";
import { TEST_KDF_PARAMS } from "./kdf";
import { createVault } from "./keys";
import { encodePayload } from "./payload";
import { fakeTimeLock } from "./timelock";

const PASSWORD = "open me later";
const unlockAt = new Date("2030-05-05T05:05:05Z");

async function escrowPublicKey() {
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
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return importEscrowPublicKey(btoa(String.fromCharCode(...spki)));
}

async function exported() {
  const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
  const timeLock = fakeTimeLock();
  const itemId = crypto.randomUUID();
  const locked = await lockItem({
    masterKey: vault.masterKey,
    itemId,
    payload: encodePayload({
      name: "letter.txt",
      type: "text/plain",
      data: utf8("Dear future me"),
    }),
    unlockAt,
    timeLock,
    escrowPublicKey: await escrowPublicKey(),
  });
  const file = createExport({ itemId, vault: vault.setup, locked, timeLock });
  return { file, vault, timeLock };
}

describe("export file", () => {
  it("is plain JSON that survives a round trip through text", async () => {
    const { file } = await exported();
    const parsed = parseExport(JSON.parse(JSON.stringify(file)));
    expect(parsed).toEqual(file);
    expect(parsed).toMatchObject({ format: "wait-for-it-export", version: 1 });
    expect(JSON.stringify(file)).not.toContain("passwordProof");
  });

  it("opens with the vault password once the date has come", async () => {
    const { file, timeLock } = await exported();
    // The time-lock rounds up to the next drand round, so it opens a moment after the date, never before.
    expect(new Date(file.timeShare.opensAt).getTime() - unlockAt.getTime()).toBeLessThan(3_000);
    const payload = await openExport(
      file,
      { password: PASSWORD },
      { timeLock, now: new Date(file.timeShare.opensAt) },
    );
    expect(payload.name).toBe("letter.txt");
    expect(fromUtf8(payload.data)).toBe("Dear future me");
  });

  it("opens with the recovery code instead of the password", async () => {
    const { file, vault, timeLock } = await exported();
    const payload = await openExport(
      file,
      { recoveryCode: vault.recoveryCode },
      { timeLock, now: new Date(file.timeShare.opensAt) },
    );
    expect(payload.name).toBe("letter.txt");
  });

  it("says when it is too early, and refuses a wrong password", async () => {
    const { file, timeLock } = await exported();
    await expect(
      openExport(file, { password: PASSWORD }, { timeLock, now: new Date(unlockAt.getTime() - 1) }),
    ).rejects.toBeInstanceOf(TooEarlyError);
    await expect(
      openExport(file, { password: "nope" }, { timeLock, now: new Date(file.timeShare.opensAt) }),
    ).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("refuses files that are not Wait For It exports or come from a newer version", () => {
    expect(() => parseExport({ hello: 1 })).toThrow(CryptoError);
    expect(() => parseExport({ format: "wait-for-it-export", version: 2 })).toThrow(
      /newer version/,
    );
  });
});
