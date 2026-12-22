/**
 * Holds the master key M, and does all key work, away from page code. M is a
 * non-extractable key: nothing, including this worker, can read its bytes. It is
 * forgotten on lock, sign-out, idle timeout, or when the tab closes.
 */
import type {
  CommitItemRequest,
  CreateNoteRequest,
  NoteView,
  VaultItemDetail,
} from "@wfi/contracts";
import {
  changeVaultPassword,
  createDeleteToken,
  createExport,
  createVault,
  decodeNoteKey,
  decodePayload,
  drandQuicknet,
  encodeNoteKey,
  encodePayload,
  fromBase64,
  generatePassword,
  hashDeleteToken,
  importEscrowPublicKey,
  InvalidRecoveryCodeError,
  lockItem,
  lockNote,
  openItem,
  openNote,
  openItemMeta,
  proveRecoveryCode,
  proveVaultPassword,
  resetVaultPasswordWithRecoveryCode,
  sealedSize,
  sealItemMeta,
  sha256,
  toBase64,
  unlockWithPassword,
  unlockWithRecoveryCode,
  WrongPasswordError,
  type ItemMeta,
  type Note,
  type Payload,
  type WrappedVaultKeys,
} from "@wfi/crypto";
import * as Comlink from "comlink";
import { fetchBeacon } from "../shared/crypto/drand";

let masterKey: CryptoKey | null = null;
/** M from a setup the server has not accepted yet. */
let pendingKey: CryptoKey | null = null;

const timeLock = drandQuicknet(fetchBeacon);

export type UnlockResult = { ok: true } | { ok: false; message: string };

function requireKey() {
  if (!masterKey) throw new Error("The vault is locked.");
  return masterKey;
}

async function attempt(open: () => Promise<CryptoKey>): Promise<UnlockResult> {
  try {
    masterKey = await open();
    return { ok: true };
  } catch (error) {
    if (error instanceof WrongPasswordError || error instanceof InvalidRecoveryCodeError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

export type NoteLockRequest = {
  noteId: string;
  note: Note;
  unlockAt: Date;
  escrow: { keyId: string; publicKey: string };
};

export type LockRequest = {
  itemId: string;
  payload: Payload;
  meta: ItemMeta;
  unlockAt: Date;
  escrow: { keyId: string; publicKey: string };
};

const api = {
  async createVault(password: string) {
    const vault = await createVault(password);
    pendingKey = vault.masterKey;
    return { setup: vault.setup, recoveryCode: vault.recoveryCode };
  },
  /** Called once the server has stored the new vault's keys. */
  adoptNewVault() {
    masterKey = pendingKey;
    pendingKey = null;
    return masterKey !== null;
  },
  unlock: (keys: WrappedVaultKeys, password: string) =>
    attempt(() => unlockWithPassword(keys, password)),
  unlockWithRecoveryCode: (keys: WrappedVaultKeys, code: string) =>
    attempt(() => unlockWithRecoveryCode(keys, code)),
  isUnlocked: () => masterKey !== null,
  forget() {
    masterKey = null;
    pendingKey = null;
  },

  /** The request body for changing the password. Wrong current password becomes a message, not an error. */
  /** What the server checks before a sensitive action. Computed here so the password stays in the browser. */
  passwordProof: (keys: WrappedVaultKeys, password: string) => proveVaultPassword(keys, password),

  async changePassword(keys: WrappedVaultKeys, current: string, next: string) {
    try {
      return { ok: true as const, body: await changeVaultPassword(keys, current, next) };
    } catch (error) {
      if (error instanceof WrongPasswordError)
        return { ok: false as const, message: error.message };
      throw error;
    }
  },

  /** The request body for setting a new password with the recovery code. */
  async resetPassword(keys: WrappedVaultKeys, code: string, next: string) {
    try {
      return {
        ok: true as const,
        body: await resetVaultPasswordWithRecoveryCode(keys, code, next),
      };
    } catch (error) {
      if (error instanceof InvalidRecoveryCodeError)
        return { ok: false as const, message: error.message };
      throw error;
    }
  },

  /** What the server checks for "I still have my recovery code". */
  async recoveryProof(code: string) {
    try {
      return { ok: true as const, proof: await proveRecoveryCode(code) };
    } catch (error) {
      if (error instanceof InvalidRecoveryCodeError)
        return { ok: false as const, message: error.message };
      throw error;
    }
  },

  generatePassword: () => generatePassword({ length: 24 }),

  /**
   * Locks a note for someone else. Returns what goes to the server, and what stays with the
   * sender: the key for the recipient's link, and the private delete token.
   */
  async lockNote(request: NoteLockRequest) {
    const locked = await lockNote({
      noteId: request.noteId,
      note: request.note,
      unlockAt: request.unlockAt,
      timeLock,
      escrowPublicKey: await importEscrowPublicKey(request.escrow.publicKey),
    });
    const deleteToken = createDeleteToken();
    const body: CreateNoteRequest = {
      id: request.noteId,
      ciphertext: toBase64(locked.ciphertext),
      deleteTokenHash: await hashDeleteToken(deleteToken),
      lock: {
        scheme: "drand-quicknet",
        round: locked.round,
        unlockAt: request.unlockAt.toISOString(),
        timeShareLocked: locked.timeShareLocked,
      },
      escrow: { keyId: request.escrow.keyId, timeShare: locked.escrowTimeShare },
    };
    return { body, key: encodeNoteKey(locked.userShare), deleteToken };
  },

  /**
   * Opens a note with the key from its link and the public drand beacon for its round, or with
   * the time share we released because drand was down.
   */
  async openNote(
    noteId: string,
    key: string,
    view: Extract<NoteView, { state: "open" }>,
  ): Promise<Note> {
    const timeShare = view.releasedTimeShare
      ? fromBase64(view.releasedTimeShare)
      : await timeLock.unlock(view.timeShare.round, view.timeShare.locked, new Date());
    return openNote({
      noteId,
      userShare: decodeNoteKey(key),
      timeShare,
      ciphertext: fromBase64(view.ciphertext),
    });
  },

  /** The size the encrypted file will have, so space can be reserved before encrypting. */
  encryptedSize: (payload: Payload) => sealedSize(encodePayload(payload).length),

  /** Encrypts everything for one item. Returns the file to upload and the request that records the lock. */
  async lock(request: LockRequest) {
    const key = requireKey();
    const locked = await lockItem({
      masterKey: key,
      itemId: request.itemId,
      payload: encodePayload(request.payload),
      unlockAt: request.unlockAt,
      timeLock,
      escrowPublicKey: await importEscrowPublicKey(request.escrow.publicKey),
    });
    const commit: CommitItemRequest = {
      encryptedMeta: toBase64(await sealItemMeta(key, request.itemId, request.meta)),
      userShareWrapped: locked.userShareWrapped,
      contentSha256: toBase64(await sha256(locked.content)),
      lock: {
        scheme: "drand-quicknet",
        round: locked.round,
        unlockAt: request.unlockAt.toISOString(),
        timeShareLocked: locked.timeShareLocked,
      },
      escrow: { keyId: request.escrow.keyId, timeShare: locked.escrowTimeShare },
    };
    return Comlink.transfer({ commit, content: locked.content }, [locked.content.buffer]);
  },

  /** Titles and kinds for the list. An item whose details cannot be read gets null. */
  async readMetas(items: { id: string; encryptedMeta: string }[]) {
    const key = requireKey();
    const result: Record<string, ItemMeta | null> = {};
    for (const item of items) {
      try {
        result[item.id] = await openItemMeta(key, item.id, fromBase64(item.encryptedMeta));
      } catch {
        result[item.id] = null;
      }
    }
    return result;
  },

  /**
   * Opens an item on or after its date, using the public drand beacon for its round. After an
   * approved emergency, or a long drand outage, the time share comes from us instead
   * (`releasedTimeShare`).
   */
  async open(
    item: VaultItemDetail,
    content: Uint8Array,
    releasedTimeShare?: string,
  ): Promise<Payload> {
    const timeShare = releasedTimeShare
      ? fromBase64(releasedTimeShare)
      : await timeLock.unlock(item.timeShare.round, item.timeShare.locked, new Date());
    const plain = await openItem({
      masterKey: requireKey(),
      itemId: item.id,
      userShareWrapped: item.userShareWrapped,
      timeShare,
      content,
    });
    return decodePayload(plain);
  },

  /** An export file: opens without us, with the vault password or recovery code, on its date. */
  buildExport(item: VaultItemDetail, vault: WrappedVaultKeys, content: Uint8Array) {
    const file = createExport({
      itemId: item.id,
      vault,
      locked: {
        round: item.timeShare.round,
        timeShareLocked: item.timeShare.locked,
        userShareWrapped: item.userShareWrapped,
        content,
      },
      timeLock,
    });
    return JSON.stringify(file, null, 2);
  },
};

export type CryptoWorkerApi = typeof api;

Comlink.expose(api);
