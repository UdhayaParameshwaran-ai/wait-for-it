import { decryptFromEscrow } from "@wfi/crypto";

/** What the worker needs from the escrow key: decrypt our spare copy of a time share. */
export type EscrowKeys = {
  decryptTimeShare(keyId: string, blob: Uint8Array, itemId: string): Promise<Uint8Array>;
};

const OAEP = { name: "RSA-OAEP", hash: "SHA-256" } as const;

/**
 * Holds private keys in memory, read from settings. For development, tests and self-hosting.
 * In production, put a managed key service behind this same interface, so the private key never
 * sits in a setting at all.
 */
export function localEscrowKeys(pkcs8ByKeyId: Record<string, string>): EscrowKeys {
  const imported = new Map<string, Promise<CryptoKey>>();
  const keyFor = (keyId: string) => {
    const pkcs8 = pkcs8ByKeyId[keyId];
    if (!pkcs8) return Promise.reject(new Error(`No escrow key is configured for "${keyId}".`));
    let key = imported.get(keyId);
    if (!key) {
      key = crypto.subtle.importKey("pkcs8", Buffer.from(pkcs8, "base64"), OAEP, false, [
        "decrypt",
      ]);
      imported.set(keyId, key);
    }
    return key;
  };
  return {
    async decryptTimeShare(keyId, blob, itemId) {
      return decryptFromEscrow(await keyFor(keyId), blob, itemId);
    },
  };
}
