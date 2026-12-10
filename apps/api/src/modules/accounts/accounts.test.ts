import { ErrorCode } from "@wfi/contracts";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { dbTestApp, requestAs, signInAs, superuserQuery } from "../../test/helpers";

const DAY = 24 * 60 * 60 * 1000;
const b64 = (bytes: number) => randomBytes(bytes).toString("base64");
const kdfParams = { memoryKib: 65_536, iterations: 3, parallelism: 1 };

function setupBody(proof = b64(32)) {
  return {
    kdfAlgorithm: "argon2id",
    kdfParams,
    kdfSalt: b64(16),
    masterKeyByPassword: b64(60),
    masterKeyByRecovery: b64(60),
    passwordProof: proof,
  };
}

let ctx: ReturnType<typeof dbTestApp>;
afterEach(async () => {
  await ctx?.app.close();
});

async function userWithVault() {
  const user = await signInAs(ctx);
  const send = requestAs(ctx, user.cookie);
  const proof = b64(32);
  const body = setupBody(proof);
  const res = await send("POST", "/v1/vault/setup", body);
  if (res.statusCode !== 201) throw new Error(`setup failed: ${res.statusCode} ${res.body}`);
  return { ...user, send, proof, body };
}

function changeBody(currentProof: string, keyVersion: number, newPasswordProof = b64(32)) {
  return {
    currentProof,
    keyVersion,
    kdfParams,
    kdfSalt: b64(16),
    masterKeyByPassword: b64(60),
    newPasswordProof,
  };
}

describe("vault setup", () => {
  it("needs a signed-in user", async () => {
    ctx = dbTestApp();
    const res = await requestAs(ctx, undefined)("POST", "/v1/vault/setup", setupBody());
    expect(res.statusCode).toBe(401);
  });

  it("stores the wrapped keys and hands them back without the password proof", async () => {
    ctx = dbTestApp();
    const { send, body } = await userWithVault();
    const keys = await send("GET", "/v1/vault/keys");
    expect(keys.statusCode).toBe(200);
    expect(keys.json()).toEqual({
      kdfAlgorithm: "argon2id",
      kdfParams,
      kdfSalt: body.kdfSalt,
      masterKeyByPassword: body.masterKeyByPassword,
      masterKeyByRecovery: body.masterKeyByRecovery,
      keyVersion: 1,
    });
    expect(keys.body).not.toContain(body.passwordProof);
    expect((await send("GET", "/v1/me")).json()).toMatchObject({
      vaultSetUp: true,
      recoveryCheckDue: false,
    });
  });

  it("stores only a slow hash of the password proof", async () => {
    ctx = dbTestApp();
    const { userId, proof } = await userWithVault();
    const [row] = await superuserQuery<{ hash: Buffer }>(
      "select password_proof_hash as hash from account.vault_keys where user_id = $1",
      [userId],
    );
    const stored = row!.hash.toString();
    expect(stored).toMatch(/^\$argon2id\$/);
    expect(stored).not.toContain(proof);
  });

  it("can be done only once", async () => {
    ctx = dbTestApp();
    const { send } = await userWithVault();
    const again = await send("POST", "/v1/vault/setup", setupBody());
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe(ErrorCode.Conflict);
  });

  it("refuses keys of the wrong size, weak settings and unknown fields", async () => {
    ctx = dbTestApp();
    const send = requestAs(ctx, (await signInAs(ctx)).cookie);
    for (const body of [
      { ...setupBody(), passwordProof: b64(16) },
      { ...setupBody(), kdfParams: { ...kdfParams, memoryKib: 1024 } },
      { ...setupBody(), extra: true },
    ]) {
      expect((await send("POST", "/v1/vault/setup", body)).statusCode).toBe(400);
    }
  });

  it("shows no keys to someone who has not set up a vault, including other users", async () => {
    ctx = dbTestApp();
    await userWithVault();
    const stranger = requestAs(ctx, (await signInAs(ctx)).cookie);
    expect((await stranger("GET", "/v1/vault/keys")).statusCode).toBe(404);
  });
});

describe("changing the vault password", () => {
  it("replaces the password-wrapped key when the current password is proven", async () => {
    ctx = dbTestApp();
    const { send, proof, body } = await userWithVault();
    const change = changeBody(proof, 1);
    expect((await send("PUT", "/v1/vault/password", change)).statusCode).toBe(204);
    const keys = (await send("GET", "/v1/vault/keys")).json();
    expect(keys).toMatchObject({
      keyVersion: 2,
      masterKeyByPassword: change.masterKeyByPassword,
      kdfSalt: change.kdfSalt,
      masterKeyByRecovery: body.masterKeyByRecovery,
    });
    // The old password no longer counts; the new one does.
    expect((await send("PUT", "/v1/vault/password", changeBody(proof, 2))).statusCode).toBe(403);
    expect(
      (await send("PUT", "/v1/vault/password", changeBody(change.newPasswordProof, 2))).statusCode,
    ).toBe(204);
  });

  it("refuses a wrong password and records the attempt", async () => {
    ctx = dbTestApp();
    const { send, userId } = await userWithVault();
    const res = await send("PUT", "/v1/vault/password", changeBody(b64(32), 1));
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(ErrorCode.Forbidden);
    const events = await superuserQuery<{ action: string; outcome: string }>(
      "select action, outcome from audit.events where actor_id = $1 and action like 'vault.%' order by occurred_at, id",
      [userId],
    );
    expect(events).toEqual([
      { action: "vault.set_up", outcome: "success" },
      { action: "vault.password_rejected", outcome: "denied" },
    ]);
  });

  it("refuses a change based on keys another device already replaced", async () => {
    ctx = dbTestApp();
    const { send, proof } = await userWithVault();
    const first = changeBody(proof, 1);
    await send("PUT", "/v1/vault/password", first);
    const stale = await send("PUT", "/v1/vault/password", changeBody(first.newPasswordProof, 1));
    expect(stale.statusCode).toBe(409);
  });
});

describe("yearly recovery code check", () => {
  it("is due a year after the last check and cleared by checking again", async () => {
    ctx = dbTestApp();
    const { email } = await userWithVault();
    ctx.clock.advance(366 * DAY);
    const send = requestAs(ctx, (await signInAs(ctx, email)).cookie);
    expect((await send("GET", "/v1/me")).json().recoveryCheckDue).toBe(true);
    expect((await send("POST", "/v1/vault/recovery-check")).statusCode).toBe(204);
    expect((await send("GET", "/v1/me")).json().recoveryCheckDue).toBe(false);
  });

  it("needs a vault first", async () => {
    ctx = dbTestApp();
    const send = requestAs(ctx, (await signInAs(ctx)).cookie);
    expect((await send("POST", "/v1/vault/recovery-check")).statusCode).toBe(404);
  });
});
