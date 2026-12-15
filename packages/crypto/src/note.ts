import { open, seal } from "./aead";
import {
  fromBase64,
  fromUtf8,
  randomBytes,
  sha256,
  toBase64,
  utf8,
  wipe,
  type Bytes,
} from "./encoding";
import { encryptForEscrow } from "./escrow";
import { CryptoError } from "./errors";
import { BlobKind } from "./format";
import { contentKey } from "./item";
import type { TimeLock } from "./timelock";

export const MAX_NOTE_CHARS = 4000;
export const MAX_NAME_CHARS = 60;

/** What a note holds. The names travel encrypted with the message. */
export type Note = { message: string; from: string; to: string };

const toBase64Url = (data: Uint8Array) =>
  toBase64(data).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** 32 bytes as 43 URL-safe characters. */
function fromBase64Url32(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text))
    throw new CryptoError("This link is damaged. Ask for it again.");
  return fromBase64(text.replaceAll("-", "+").replaceAll("_", "/") + "=");
}

/** The user share U, as it travels in the link after the #. */
export const encodeNoteKey = toBase64Url;
export const decodeNoteKey = fromBase64Url32;

/** The sender's private delete link carries this; the server keeps only its hash. */
export const createDeleteToken = () => toBase64Url(randomBytes(32));

export async function hashDeleteToken(token: string): Promise<string> {
  return toBase64(await sha256(fromBase64Url32(token)));
}

function checkNote(note: Note) {
  if (note.message.trim() === "" || note.message.length > MAX_NOTE_CHARS) {
    throw new CryptoError(`The message needs 1 to ${MAX_NOTE_CHARS} characters.`);
  }
  if (note.from.length > MAX_NAME_CHARS || note.to.length > MAX_NAME_CHARS) {
    throw new CryptoError(`A name can have up to ${MAX_NAME_CHARS} characters.`);
  }
}

export type LockNoteInput = {
  noteId: string;
  note: Note;
  unlockAt: Date;
  timeLock: TimeLock;
  escrowPublicKey: CryptoKey;
};

/**
 * Locks a note in the sender's browser. U goes into the link and never to a server; T is
 * time-locked and also kept for escrow. Notes have no account, so nothing wraps U.
 */
export async function lockNote(input: LockNoteInput) {
  checkNote(input.note);
  const userShare = randomBytes(32);
  const timeShare = randomBytes(32);
  try {
    const round = input.timeLock.roundAt(input.unlockAt);
    const plain = utf8(
      JSON.stringify({ message: input.note.message, from: input.note.from, to: input.note.to }),
    );
    return {
      userShare,
      round,
      timeShareLocked: await input.timeLock.lock(round, timeShare),
      escrowTimeShare: toBase64(
        await encryptForEscrow(input.escrowPublicKey, timeShare, input.noteId),
      ),
      ciphertext: await seal(
        await contentKey(userShare, timeShare),
        plain,
        BlobKind.Note,
        utf8(input.noteId),
      ),
    };
  } finally {
    wipe(timeShare);
  }
}

export async function openNote(input: {
  noteId: string;
  userShare: Uint8Array;
  timeShare: Uint8Array;
  ciphertext: Uint8Array;
}): Promise<Note> {
  const plain = await open(
    await contentKey(input.userShare, input.timeShare),
    input.ciphertext,
    BlobKind.Note,
    utf8(input.noteId),
  );
  const data: unknown = JSON.parse(fromUtf8(plain));
  const note = data as Note;
  if (
    typeof data !== "object" ||
    data === null ||
    typeof note.message !== "string" ||
    typeof note.from !== "string" ||
    typeof note.to !== "string"
  ) {
    throw new CryptoError("This note is damaged.");
  }
  return { message: note.message, from: note.from, to: note.to };
}
