import { concat, fromUtf8, utf8 } from "./encoding";
import { CryptoError } from "./errors";

export type Payload = { name: string; type: string; data: Uint8Array };

/**
 * What goes inside an item's encryption: its name and type travel encrypted with the
 * data. Layout: 4-byte big-endian length, that many bytes of JSON {name, type}, then data.
 */
export function encodePayload(payload: Payload) {
  const meta = utf8(JSON.stringify({ name: payload.name, type: payload.type }));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, meta.length);
  return concat(length, meta, payload.data);
}

export function decodePayload(plain: Uint8Array): Payload {
  if (plain.length < 4) throw new CryptoError("Damaged item.");
  const length = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
  if (4 + length > plain.length) throw new CryptoError("Damaged item.");
  const meta = JSON.parse(fromUtf8(plain.subarray(4, 4 + length))) as {
    name: string;
    type: string;
  };
  return { name: meta.name, type: meta.type, data: plain.slice(4 + length) };
}
