import { open, seal } from "./aead";
import { fromUtf8, utf8 } from "./encoding";
import { CryptoError } from "./errors";
import { BlobKind } from "./format";

export const ITEM_KINDS = ["password", "text", "file"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export type ItemMeta = { title: string; kind: ItemKind };

export const MAX_TITLE_LENGTH = 100;

/**
 * The title and kind, encrypted with M so the server never sees them. They can be read
 * whenever the vault is unlocked, even while the item itself is still locked.
 */
export async function sealItemMeta(masterKey: CryptoKey, itemId: string, meta: ItemMeta) {
  const title = meta.title.trim();
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    throw new CryptoError(`A title needs 1 to ${MAX_TITLE_LENGTH} characters.`);
  }
  if (!ITEM_KINDS.includes(meta.kind)) throw new CryptoError("Unknown item kind.");
  return seal(
    masterKey,
    utf8(JSON.stringify({ title, kind: meta.kind })),
    BlobKind.ItemMeta,
    utf8(itemId),
  );
}

export async function openItemMeta(
  masterKey: CryptoKey,
  itemId: string,
  sealed: Uint8Array,
): Promise<ItemMeta> {
  const data: unknown = JSON.parse(
    fromUtf8(await open(masterKey, sealed, BlobKind.ItemMeta, utf8(itemId))),
  );
  if (
    typeof data !== "object" ||
    data === null ||
    typeof (data as ItemMeta).title !== "string" ||
    !ITEM_KINDS.includes((data as ItemMeta).kind)
  ) {
    throw new CryptoError("This item's details are damaged.");
  }
  return { title: (data as ItemMeta).title, kind: (data as ItemMeta).kind };
}
