/**
 * Holds the master key M, and does all key work, away from page code. M is a
 * non-extractable key: nothing, including this worker, can read its bytes. It is
 * forgotten on lock, sign-out, idle timeout, or when the tab closes.
 */
import {
  createVault,
  InvalidRecoveryCodeError,
  unlockWithPassword,
  unlockWithRecoveryCode,
  WrongPasswordError,
  type WrappedVaultKeys,
} from "@wfi/crypto";
import * as Comlink from "comlink";

let masterKey: CryptoKey | null = null;
/** M from a setup the server has not accepted yet. */
let pendingKey: CryptoKey | null = null;

export type UnlockResult = { ok: true } | { ok: false; message: string };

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
};

export type CryptoWorkerApi = typeof api;

Comlink.expose(api);
