import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectAs, startTestDatabase, type DatabaseUrls } from "./testing";

let urls: DatabaseUrls;
let stop: () => Promise<unknown>;
let api: pg.Client;
let worker: pg.Client;
let migrator: pg.Client;

beforeAll(async () => {
  ({ urls, stop } = await startTestDatabase());
  api = await connectAs(urls.api);
  worker = await connectAs(urls.worker);
  migrator = await connectAs(urls.migrator);
});

afterAll(async () => {
  await Promise.all([api?.end(), worker?.end(), migrator?.end()]);
  await stop?.();
});

async function insertUser(email = `${randomUUID()}@example.com`) {
  const id = randomUUID();
  await api.query("insert into account.users (id, email) values ($1, $2)", [id, email]);
  return id;
}

async function insertSession(userId: string, expiresAt = new Date(Date.now() + 86_400_000)) {
  const id = randomUUID();
  await api.query(
    `insert into account.sessions (id, token_hash, user_id, expires_at, recent_auth_at, device_label)
     values ($1, $2, $3, $4, now(), 'Chrome on Windows')`,
    [id, randomBytes(32), userId, expiresAt],
  );
  return id;
}

describe("account.users", () => {
  it("treats emails that differ only in case as the same account", async () => {
    await insertUser("Asha@Example.com");
    await expect(insertUser("asha@example.com")).rejects.toThrow(/duplicate key/);
  });

  it("defaults the role to user and refuses unknown roles", async () => {
    const id = await insertUser();
    const { rows } = await api.query("select role from account.users where id = $1", [id]);
    expect(rows[0].role).toBe("user");
    await expect(
      api.query("update account.users set role = 'admin' where id = $1", [id]),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("account.auth_identities", () => {
  it("requires a Google subject for Google and none for email", async () => {
    const userId = await insertUser();
    const insert = (provider: string, subject: string | null) =>
      api.query(
        "insert into account.auth_identities (id, user_id, provider, provider_subject) values ($1, $2, $3, $4)",
        [randomUUID(), userId, provider, subject],
      );
    await expect(insert("google", null)).rejects.toThrow(/check constraint/);
    await expect(insert("email", "abc")).rejects.toThrow(/check constraint/);
    await expect(insert("github", null)).rejects.toThrow(/check constraint/);
    await insert("email", null);
    await expect(insert("email", null)).rejects.toThrow(/duplicate key/);
  });

  it("does not let two users share one Google account", async () => {
    const subject = randomUUID();
    const link = async (userId: string) =>
      api.query(
        "insert into account.auth_identities (id, user_id, provider, provider_subject) values ($1, $2, 'google', $3)",
        [randomUUID(), userId, subject],
      );
    await link(await insertUser());
    await expect(link(await insertUser())).rejects.toThrow(/duplicate key/);
  });
});

describe("account.sessions", () => {
  it("is removed with its user", async () => {
    const userId = await insertUser();
    const sessionId = await insertSession(userId);
    await api.query("delete from account.users where id = $1", [userId]);
    const { rowCount } = await api.query("select 1 from account.sessions where id = $1", [
      sessionId,
    ]);
    expect(rowCount).toBe(0);
  });

  it("lets the worker delete expired sessions and sign-in links", async () => {
    const userId = await insertUser();
    const sessionId = await insertSession(userId, new Date(Date.now() - 1000));
    await api.query(
      "insert into account.sign_in_tokens (token_hash, email, expires_at) values ($1, 'x@example.com', now() - interval '1 minute')",
      [randomBytes(32)],
    );
    await worker.query("delete from account.sessions where expires_at < now()");
    const tokens = await worker.query(
      "delete from account.sign_in_tokens where expires_at < now()",
    );
    const { rowCount } = await api.query("select 1 from account.sessions where id = $1", [
      sessionId,
    ]);
    expect(rowCount).toBe(0);
    expect(tokens.rowCount).toBeGreaterThan(0);
  });
});

describe("account.vault_keys", () => {
  it("holds one row per user", async () => {
    const userId = await insertUser();
    const insert = () =>
      api.query(
        `insert into account.vault_keys (user_id, kdf_algorithm, kdf_params, kdf_salt, master_key_by_password,
           master_key_by_recovery, password_proof_hash)
         values ($1, 'argon2id', '{"memoryKib":65536,"iterations":3,"parallelism":1}', $2, $2, $2, $2)`,
        [userId, randomBytes(16)],
      );
    await insert();
    await expect(insert()).rejects.toThrow(/duplicate key/);
    const { rows } = await api.query(
      "select key_version from account.vault_keys where user_id = $1",
      [userId],
    );
    expect(rows[0].key_version).toBe(1);
  });
});

describe("audit.events", () => {
  async function insertEvent(client: pg.Client) {
    const id = randomUUID();
    await client.query(
      `insert into audit.events (id, actor_type, action, outcome, request_id, details)
       values ($1, 'user', 'auth.signed_in', 'success', 'req-1', '{}')`,
      [id],
    );
    return id;
  }

  it("lets the api and worker add events but not read, change or remove them", async () => {
    const id = await insertEvent(api);
    await insertEvent(worker);
    await expect(api.query("select * from audit.events")).rejects.toThrow(/permission denied/);
    await expect(
      api.query("update audit.events set outcome = 'failed' where id = $1", [id]),
    ).rejects.toThrow(/permission denied/);
    await expect(api.query("delete from audit.events where id = $1", [id])).rejects.toThrow(
      /permission denied/,
    );
  });

  it("refuses changes even from the owner of the table", async () => {
    const id = await insertEvent(migrator);
    await expect(
      migrator.query("update audit.events set outcome = 'failed' where id = $1", [id]),
    ).rejects.toThrow(/insert-only/);
    await expect(migrator.query("delete from audit.events where id = $1", [id])).rejects.toThrow(
      /insert-only/,
    );
  });

  it("refuses unknown actor types and outcomes", async () => {
    await expect(
      api.query(
        "insert into audit.events (id, actor_type, action, outcome) values ($1, 'robot', 'x', 'success')",
        [randomUUID()],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
