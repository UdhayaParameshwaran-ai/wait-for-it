import { importAesKey, open, seal } from "./aead";
import { concat, fromBase64, randomBytes, toBase64, utf8, wipe, type Bytes } from "./encoding";
import { encryptForEscrow } from "./escrow";
import { BlobKind } from "./format";
import { subkey } from "./kdf";
import type { TimeLock } from "./timelock";

/** Content key = HKDF-SHA-256(U ‖ T). Never stored. */
export async function contentKey(userShare: Uint8Array, timeShare: Uint8Array) {
  const ikm = concat(userShare, timeShare);
  const raw = await subkey(ikm, "content");
  const key = await importAesKey(raw);
  wipe(ikm, raw);
  return key;
}

export type LockItemInput = {
  masterKey: CryptoKey;
  itemId: string;
  payload: Uint8Array;
  unlockAt: Date;
  timeLock: TimeLock;
  escrowPublicKey: CryptoKey;
};

/**
 * Locks an item in the browser. U is wrapped by M (only the owner can unwrap it);
 * T is time-locked to the unlock round and also encrypted for escrow. Neither alone opens it.
 */
export async function lockItem(input: LockItemInput) {
  const context = utf8(input.itemId);
  const userShare = randomBytes(32);
  const timeShare = randomBytes(32);
  try {
    const round = input.timeLock.roundAt(input.unlockAt);
    const content = await seal(
      await contentKey(userShare, timeShare),
      input.payload,
      BlobKind.Content,
      context,
    );
    return {
      round,
      timeLockScheme: input.timeLock.scheme,
      timeShareLocked: await input.timeLock.lock(round, timeShare),
      userShareWrapped: toBase64(
        await seal(input.masterKey, userShare, BlobKind.UserShare, context),
      ),
      escrowTimeShare: toBase64(
        await encryptForEscrow(input.escrowPublicKey, timeShare, input.itemId),
      ),
      content,
    };
  } finally {
    wipe(userShare, timeShare);
  }
}

export type OpenItemInput = {
  masterKey: CryptoKey;
  itemId: string;
  userShareWrapped: string;
  /** From the time-lock once the date has come, or from an escrow release. */
  timeShare: Uint8Array;
  content: Uint8Array;
};

export async function openItem(input: OpenItemInput): Promise<Bytes> {
  const context = utf8(input.itemId);
  const userShare = await open(
    input.masterKey,
    fromBase64(input.userShareWrapped),
    BlobKind.UserShare,
    context,
  );
  try {
    return await open(
      await contentKey(userShare, input.timeShare),
      input.content,
      BlobKind.Content,
      context,
    );
  } finally {
    wipe(userShare);
  }
}
