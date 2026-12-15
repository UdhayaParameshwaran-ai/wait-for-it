import { vaultSetupRequestSchema } from "@wfi/contracts";
import { describe, expect, it } from "vitest";
import { open, seal } from "./aead";
import { fromBase64, utf8 } from "./encoding";
import { InvalidRecoveryCodeError, WrongPasswordError } from "./errors";
import { BlobKind } from "./format";
import { TEST_KDF_PARAMS } from "./kdf";
import {
  changeVaultPassword,
  createVault,
  proveRecoveryCode,
  proveVaultPassword,
  resetVaultPasswordWithRecoveryCode,
  unlockWithPassword,
  unlockWithRecoveryCode,
} from "./keys";
import { generateRecoveryCode } from "./recovery-code";

const PASSWORD = "correct horse battery staple";

async function sameKey(a: CryptoKey, b: CryptoKey) {
  const blob = await seal(a, utf8("probe"), BlobKind.UserShare);
  return new TextDecoder().decode(await open(b, blob, BlobKind.UserShare)) === "probe";
}

describe("creating a vault", () => {
  it("produces exactly what the server's setup endpoint accepts", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(vaultSetupRequestSchema.parse(vault.setup)).toEqual(vault.setup);
    expect(fromBase64(vault.setup.kdfSalt)).toHaveLength(16);
  });

  it("keeps the master key inside the crypto layer: it cannot be exported", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(vault.masterKey.extractable).toBe(false);
  });
});

describe("unlocking", () => {
  it("opens the same master key with the password or the recovery code", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(await sameKey(vault.masterKey, await unlockWithPassword(vault.setup, PASSWORD))).toBe(
      true,
    );
    expect(
      await sameKey(vault.masterKey, await unlockWithRecoveryCode(vault.setup, vault.recoveryCode)),
    ).toBe(true);
  });

  it("refuses a wrong password", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    await expect(
      unlockWithPassword(vault.setup, "Correct horse battery staple"),
    ).rejects.toBeInstanceOf(WrongPasswordError);
  });

  it("refuses a well-formed recovery code that belongs to someone else", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    const other = (await generateRecoveryCode()).code;
    await expect(unlockWithRecoveryCode(vault.setup, other)).rejects.toBeInstanceOf(
      InvalidRecoveryCodeError,
    );
  });

  it("proves the password with the same proof the server stored", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(await proveVaultPassword(vault.setup, PASSWORD)).toBe(vault.setup.passwordProof);
  });
});

describe("changing the vault password", () => {
  it("re-wraps the same master key; the recovery code keeps working", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    const change = await changeVaultPassword(
      vault.setup,
      PASSWORD,
      "new password here",
      TEST_KDF_PARAMS,
    );
    expect(change.currentProof).toBe(vault.setup.passwordProof);

    const updated = { ...vault.setup, ...change };
    expect(
      await sameKey(vault.masterKey, await unlockWithPassword(updated, "new password here")),
    ).toBe(true);
    await expect(unlockWithPassword(updated, PASSWORD)).rejects.toBeInstanceOf(WrongPasswordError);
    expect(
      await sameKey(vault.masterKey, await unlockWithRecoveryCode(updated, vault.recoveryCode)),
    ).toBe(true);
    expect(await proveVaultPassword(updated, "new password here")).toBe(change.newPasswordProof);
  });

  it("refuses to change without the current password", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    await expect(
      changeVaultPassword(vault.setup, "guess", "new password", TEST_KDF_PARAMS),
    ).rejects.toBeInstanceOf(WrongPasswordError);
  });
});

describe("the recovery proof", () => {
  it("is made at setup, and recomputed from the code alone", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(vaultSetupRequestSchema.parse(vault.setup).recoveryProof).toBe(
      await proveRecoveryCode(vault.recoveryCode),
    );
  });

  it("differs from the password proof and from the key that wraps M", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(vault.setup.recoveryProof).not.toBe(vault.setup.passwordProof);
    expect(vault.setup.recoveryProof).not.toBe(vault.setup.masterKeyByRecovery);
  });

  it("differs for another code", async () => {
    const a = await createVault(PASSWORD, TEST_KDF_PARAMS);
    const b = await createVault(PASSWORD, TEST_KDF_PARAMS);
    expect(a.setup.recoveryProof).not.toBe(b.setup.recoveryProof);
  });
});

describe("resetting a forgotten vault password with the recovery code", () => {
  it("sets a new password for the same master key, and the code keeps working", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    const reset = await resetVaultPasswordWithRecoveryCode(
      vault.setup,
      vault.recoveryCode,
      "a brand new password",
      TEST_KDF_PARAMS,
    );
    expect(reset.recoveryProof).toBe(vault.setup.recoveryProof);

    const updated = { ...vault.setup, ...reset };
    expect(
      await sameKey(vault.masterKey, await unlockWithPassword(updated, "a brand new password")),
    ).toBe(true);
    await expect(unlockWithPassword(updated, PASSWORD)).rejects.toBeInstanceOf(WrongPasswordError);
    expect(
      await sameKey(vault.masterKey, await unlockWithRecoveryCode(updated, vault.recoveryCode)),
    ).toBe(true);
    expect(await proveVaultPassword(updated, "a brand new password")).toBe(reset.newPasswordProof);
  });

  it("refuses a code that belongs to another vault", async () => {
    const vault = await createVault(PASSWORD, TEST_KDF_PARAMS);
    const other = await generateRecoveryCode();
    await expect(
      resetVaultPasswordWithRecoveryCode(
        vault.setup,
        other.code,
        "new password!!",
        TEST_KDF_PARAMS,
      ),
    ).rejects.toBeInstanceOf(InvalidRecoveryCodeError);
  });
});
