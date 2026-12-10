/**
 * Writes the golden v1 export used by fixtures.test.ts. Run once per format version:
 *   pnpm --filter @wfi/crypto exec tsx scripts/make-fixture.ts
 * Needs network access to fetch one public drand beacon. Never regenerate an existing
 * version's fixture: its whole point is that old files keep opening.
 */
import { writeFileSync } from "node:fs";
import {
  createExport,
  createVault,
  drandQuicknet,
  encodePayload,
  importEscrowPublicKey,
  lockItem,
  QUICKNET,
  TEST_KDF_PARAMS,
  utf8,
} from "../src/index";

const fetchBeacon = async (round: number) => {
  const res = await fetch(`https://api.drand.sh/${QUICKNET.hash}/public/${round}`);
  if (!res.ok) throw new Error(`drand answered ${res.status}`);
  return (await res.json()) as { round: number; randomness: string; signature: string };
};

const timeLock = drandQuicknet(fetchBeacon);
const vault = await createVault("fixture password", TEST_KDF_PARAMS);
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
const itemId = "0193a000-0000-7000-8000-00000000f107";
const locked = await lockItem({
  masterKey: vault.masterKey,
  itemId,
  payload: encodePayload({
    name: "fixture.txt",
    type: "text/plain",
    data: utf8("Wait For It export format v1"),
  }),
  unlockAt: new Date("2026-12-01T00:00:00Z"),
  timeLock,
  escrowPublicKey: await importEscrowPublicKey(btoa(String.fromCharCode(...spki))),
});
const beacon = await fetchBeacon(locked.round);

const url = (name: string) => new URL(`../fixtures/${name}`, import.meta.url);
writeFileSync(
  url("export-v1.json"),
  JSON.stringify(createExport({ itemId, vault: vault.setup, locked, timeLock }), null, 2) + "\n",
);
writeFileSync(
  url("export-v1.secrets.json"),
  JSON.stringify(
    { password: "fixture password", recoveryCode: vault.recoveryCode, beacon },
    null,
    2,
  ) + "\n",
);
console.log(`fixture written for round ${locked.round}`);
