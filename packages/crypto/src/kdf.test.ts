import { hashRaw } from "@node-rs/argon2";
import { hkdfSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { argon2id, deriveVaultPasswordKeys, hkdf, TEST_KDF_PARAMS } from "./kdf";
import { fromHex, toHex } from "./encoding";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("argon2id", () => {
  it("matches the reference implementation's test vector", async () => {
    const out = await argon2id(utf8("password"), utf8("somesalt"), {
      memoryKib: 65_536,
      iterations: 2,
      parallelism: 1,
    });
    expect(toHex(out)).toBe("09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
  });

  it("agrees with an independent implementation", async () => {
    const params = { memoryKib: 19_456, iterations: 2, parallelism: 1 };
    const ours = await argon2id(utf8("vault password"), utf8("0123456789abcdef"), params);
    const theirs = await hashRaw(utf8("vault password"), {
      salt: Buffer.from(utf8("0123456789abcdef")),
      memoryCost: params.memoryKib,
      timeCost: params.iterations,
      parallelism: params.parallelism,
      outputLen: 32,
      algorithm: 2,
    });
    expect(toHex(ours)).toBe(theirs.toString("hex"));
  });
});

describe("hkdf", () => {
  it("matches RFC 5869 test case 1", async () => {
    const okm = await hkdf(
      fromHex("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b"),
      fromHex("000102030405060708090a0b0c"),
      fromHex("f0f1f2f3f4f5f6f7f8f9"),
      42,
    );
    expect(toHex(okm)).toBe(
      "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
    );
  });

  it("agrees with Node's implementation", async () => {
    const ikm = utf8("input");
    const ours = await hkdf(ikm, new Uint8Array(), utf8("wfi/test"), 32);
    expect(toHex(ours)).toBe(
      Buffer.from(hkdfSync("sha256", ikm, new Uint8Array(), utf8("wfi/test"), 32)).toString("hex"),
    );
  });
});

describe("vault password keys", () => {
  const salt = fromHex("00112233445566778899aabbccddeeff");

  it("gives the same proof for the same password and salt", async () => {
    const a = await deriveVaultPasswordKeys("correct horse", salt, TEST_KDF_PARAMS);
    const b = await deriveVaultPasswordKeys("correct horse", salt, TEST_KDF_PARAMS);
    expect(toHex(a.proof)).toBe(toHex(b.proof));
    expect(a.proof).toHaveLength(32);
  });

  it("gives a different proof for another password or salt", async () => {
    const base = await deriveVaultPasswordKeys("correct horse", salt, TEST_KDF_PARAMS);
    const otherPassword = await deriveVaultPasswordKeys("correct horsf", salt, TEST_KDF_PARAMS);
    const otherSalt = await deriveVaultPasswordKeys(
      "correct horse",
      fromHex("ff".repeat(16)),
      TEST_KDF_PARAMS,
    );
    expect(toHex(otherPassword.proof)).not.toBe(toHex(base.proof));
    expect(toHex(otherSalt.proof)).not.toBe(toHex(base.proof));
  });

  it("keeps the wrapping key out of reach: it cannot be exported", async () => {
    const { wrapKey } = await deriveVaultPasswordKeys("correct horse", salt, TEST_KDF_PARAMS);
    expect(wrapKey.extractable).toBe(false);
  });

  it("treats differently composed but equal-looking passwords as the same (NFC)", async () => {
    const composed = await deriveVaultPasswordKeys("café", salt, TEST_KDF_PARAMS);
    const decomposed = await deriveVaultPasswordKeys("café", salt, TEST_KDF_PARAMS);
    expect(toHex(decomposed.proof)).toBe(toHex(composed.proof));
  });
});
