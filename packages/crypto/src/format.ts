/**
 * Every encrypted blob starts with the same header, so algorithms can change later
 * without breaking items locked years ago:
 *
 *   0..3   "WFI"
 *   3      format version (1)
 *   4      kind: what the blob holds (BlobKind)
 *   5      algorithm (1 = AES-256-GCM)
 *   6..18  nonce (12 bytes)
 *   18..   ciphertext, then the 16-byte tag
 *
 * The whole header, plus an optional context such as the item id, is authenticated.
 */
export const MAGIC = [0x57, 0x46, 0x49] as const;
export const FORMAT_VERSION = 1;
export const HEADER_LENGTH = 18;
export const NONCE_LENGTH = 12;

export const Algorithm = {
  Aes256Gcm: 1,
  RsaOaepSha256: 2,
} as const;

export const BlobKind = {
  MasterKeyByPassword: 1,
  MasterKeyByRecovery: 2,
  UserShare: 3,
  Content: 4,
  EscrowTimeShare: 5,
  ItemMeta: 6,
  Note: 7,
} as const;
export type BlobKind = (typeof BlobKind)[keyof typeof BlobKind];
