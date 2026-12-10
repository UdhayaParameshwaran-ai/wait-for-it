import { fromBase64, toBase64 } from "./encoding";
import { CryptoError } from "./errors";
import { openItem } from "./item";
import { unlockWithPassword, unlockWithRecoveryCode, type WrappedVaultKeys } from "./keys";
import { decodePayload, type Payload } from "./payload";
import type { TimeLock } from "./timelock";

export const EXPORT_FORMAT = "wait-for-it-export";
export const EXPORT_VERSION = 1;

/**
 * Everything needed to open one item without our servers: the encrypted content, the
 * wrapped user share, the wrapped master key and the time-locked time share.
 * Opening it still needs the vault password or recovery code, and the date.
 */
export type ExportFile = {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  itemId: string;
  vault: WrappedVaultKeys;
  userShareWrapped: string;
  timeShare: { scheme: string; round: number; opensAt: string; locked: string };
  content: string;
};

export function createExport(input: {
  itemId: string;
  vault: WrappedVaultKeys;
  locked: { round: number; timeShareLocked: string; userShareWrapped: string; content: Uint8Array };
  timeLock: TimeLock;
}): ExportFile {
  const { kdfAlgorithm, kdfParams, kdfSalt, masterKeyByPassword, masterKeyByRecovery } =
    input.vault;
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    itemId: input.itemId,
    vault: { kdfAlgorithm, kdfParams, kdfSalt, masterKeyByPassword, masterKeyByRecovery },
    userShareWrapped: input.locked.userShareWrapped,
    timeShare: {
      scheme: input.timeLock.scheme,
      round: input.locked.round,
      opensAt: input.timeLock.timeOfRound(input.locked.round).toISOString(),
      locked: input.locked.timeShareLocked,
    },
    content: toBase64(input.locked.content),
  };
}

const isString = (v: unknown): v is string => typeof v === "string";
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function parseExport(data: unknown): ExportFile {
  if (!isObject(data) || data["format"] !== EXPORT_FORMAT)
    throw new CryptoError("This is not a Wait For It export file.");
  if (data["version"] !== EXPORT_VERSION) {
    throw new CryptoError(
      `Export version ${String(data["version"])} needs a newer version of the opener.`,
    );
  }
  const vault = data["vault"];
  const timeShare = data["timeShare"];
  const valid =
    isString(data["itemId"]) &&
    isString(data["userShareWrapped"]) &&
    isString(data["content"]) &&
    isObject(vault) &&
    vault["kdfAlgorithm"] === "argon2id" &&
    isObject(vault["kdfParams"]) &&
    ["kdfSalt", "masterKeyByPassword", "masterKeyByRecovery"].every((k) => isString(vault[k])) &&
    isObject(timeShare) &&
    isString(timeShare["scheme"]) &&
    Number.isInteger(timeShare["round"]) &&
    isString(timeShare["opensAt"]) &&
    isString(timeShare["locked"]);
  if (!valid) throw new CryptoError("This export file is incomplete or damaged.");
  return data as ExportFile;
}

export type Secret = { password: string } | { recoveryCode: string };

/** How to get the time share: from the time-lock (on or after the date) or from an escrow release. */
export type TimeShareSource = { timeLock: TimeLock; now: Date } | { timeShare: Uint8Array };

export async function openExport(
  file: ExportFile,
  secret: Secret,
  source: TimeShareSource,
): Promise<Payload> {
  const timeShare =
    "timeShare" in source
      ? source.timeShare
      : await source.timeLock.unlock(file.timeShare.round, file.timeShare.locked, source.now);
  const masterKey =
    "password" in secret
      ? await unlockWithPassword(file.vault, secret.password)
      : await unlockWithRecoveryCode(file.vault, secret.recoveryCode);
  const plain = await openItem({
    masterKey,
    itemId: file.itemId,
    userShareWrapped: file.userShareWrapped,
    timeShare,
    content: fromBase64(file.content),
  });
  return decodePayload(plain);
}
