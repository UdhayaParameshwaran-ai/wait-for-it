import { ErrorCode } from "@wfi/contracts";
import { afterEach, describe, expect, it } from "vitest";
import {
  dbTestApp,
  SESSION_COOKIE,
  superuserQuery,
  uniqueEmail,
  WEB_ORIGIN,
} from "../../test/helpers";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

let ctx: ReturnType<typeof dbTestApp>;
afterEach(async () => {
  await ctx?.app.close();
});

function post(url: string, payload?: object, cookie?: string) {
  return ctx.app.inject({
    method: "POST",
    url,
    payload,
    headers: { origin: WEB_ORIGIN, "user-agent": CHROME },
    cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
  });
}

function get(url: string, cookie?: string) {
  return ctx.app.inject({
    method: "GET",
    url,
    cookies: cookie ? { [SESSION_COOKIE]: cookie } : {},
  });
}

/** The token from the newest email sent to an address. */
function tokenFromEmail(email: string) {
  const message = ctx.mailer.sent.findLast((m) => m.to === email);
  const match = message?.text.match(/#token=([A-Za-z0-9_-]{43})/);
  if (!match?.[1]) throw new Error(`No sign-in link sent to ${email}`);
  return match[1];
}

async function signIn(email: string) {
  await post("/v1/auth/email-link", { email });
  const res = await post("/v1/auth/email-link/verify", { token: tokenFromEmail(email) });
  const cookie = res.cookies.find((c) => c.name === SESSION_COOKIE);
  if (!cookie) throw new Error(`Sign-in failed: ${res.statusCode} ${res.body}`);
  return { res, cookie: cookie.value };
}

describe("email link", () => {
  it("emails a link that opens the web app with the token kept out of server logs", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const res = await post("/v1/auth/email-link", { email });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ ok: true });
    expect(ctx.mailer.sent).toHaveLength(1);
    expect(ctx.mailer.sent[0]).toMatchObject({
      to: email,
      subject: "Your Wait For It sign-in link",
    });
    expect(ctx.mailer.sent[0]!.text).toContain(`${WEB_ORIGIN}/auth/link#token=`);
  });

  it("refuses an invalid email", async () => {
    ctx = dbTestApp();
    const res = await post("/v1/auth/email-link", { email: "nope" });
    expect(res.statusCode).toBe(400);
    expect(ctx.mailer.sent).toHaveLength(0);
  });

  it("sends at most 3 links per address in the link lifetime, with the same reply each time", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    for (let i = 0; i < 4; i++) {
      const res = await post("/v1/auth/email-link", { email });
      expect(res.statusCode).toBe(202);
    }
    expect(ctx.mailer.sent).toHaveLength(3);
    ctx.clock.advance(16 * MINUTE);
    await post("/v1/auth/email-link", { email });
    expect(ctx.mailer.sent).toHaveLength(4);
  });

  it("limits link requests per client", async () => {
    ctx = dbTestApp();
    const replies = [];
    for (let i = 0; i < 11; i++)
      replies.push((await post("/v1/auth/email-link", { email: uniqueEmail() })).statusCode);
    expect(replies.at(-1)).toBe(429);
  });
});

describe("verifying a link", () => {
  it("signs in with a secure session cookie and creates the account on first use", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const { res } = await signIn(email);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ email, role: "user", vaultSetUp: false });
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toMatch(/__Host-session=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\//);
  });

  it("keeps one account per email, whatever its case", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const first = await signIn(email);
    const second = await signIn(email.toUpperCase());
    expect(second.res.json().id).toBe(first.res.json().id);
  });

  it("refuses a link that was already used", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    await post("/v1/auth/email-link", { email });
    const token = tokenFromEmail(email);
    expect((await post("/v1/auth/email-link/verify", { token })).statusCode).toBe(200);
    const again = await post("/v1/auth/email-link/verify", { token });
    expect(again.statusCode).toBe(401);
    expect(again.json().code).toBe(ErrorCode.Unauthenticated);
  });

  it("refuses an expired link", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    await post("/v1/auth/email-link", { email });
    ctx.clock.advance(16 * MINUTE);
    const res = await post("/v1/auth/email-link/verify", { token: tokenFromEmail(email) });
    expect(res.statusCode).toBe(401);
  });

  it("records the sign-in in the audit log without the email", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const { res } = await signIn(email);
    const rows = await superuserQuery<{
      action: string;
      outcome: string;
      request_id: string;
      details: object;
    }>("select action, outcome, request_id, details from audit.events where actor_id = $1", [
      res.json().id,
    ]);
    expect(rows).toEqual([
      {
        action: "auth.signed_in",
        outcome: "success",
        request_id: res.headers["x-request-id"],
        details: { method: "email" },
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(email);
  });
});

describe("cross-site protection", () => {
  it("refuses state-changing requests from another origin or with no origin", async () => {
    ctx = dbTestApp();
    for (const headers of [{ origin: "https://evil.example" }, {}]) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/v1/auth/email-link",
        payload: { email: uniqueEmail() },
        headers,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe(ErrorCode.Forbidden);
    }
    expect(ctx.mailer.sent).toHaveLength(0);
  });
});

describe("sessions", () => {
  it("answers /v1/me only with a valid session", async () => {
    ctx = dbTestApp();
    expect((await get("/v1/me")).statusCode).toBe(401);
    expect((await get("/v1/me", "A".repeat(43))).statusCode).toBe(401);
    const { cookie } = await signIn(uniqueEmail());
    expect((await get("/v1/me", cookie)).statusCode).toBe(200);
  });

  it("ends after 7 days unused", async () => {
    ctx = dbTestApp();
    const { cookie } = await signIn(uniqueEmail());
    ctx.clock.advance(6 * DAY);
    expect((await get("/v1/me", cookie)).statusCode).toBe(200);
    ctx.clock.advance(6 * DAY);
    expect((await get("/v1/me", cookie)).statusCode).toBe(200);
    ctx.clock.advance(8 * DAY);
    expect((await get("/v1/me", cookie)).statusCode).toBe(401);
  });

  it("ends after 30 days even when used every day", async () => {
    ctx = dbTestApp();
    const { cookie } = await signIn(uniqueEmail());
    for (let day = 1; day < 30; day++) {
      ctx.clock.advance(DAY);
      expect((await get("/v1/me", cookie)).statusCode).toBe(200);
    }
    ctx.clock.advance(DAY);
    expect((await get("/v1/me", cookie)).statusCode).toBe(401);
  });

  it("writes last-seen at most once a minute", async () => {
    ctx = dbTestApp();
    const { cookie } = await signIn(uniqueEmail());
    const lastSeen = async () =>
      (
        await superuserQuery<{ t: Date }>(
          "select max(last_seen_at) as t from account.sessions where token_hash = sha256($1::bytea)",
          [Buffer.from(cookie)],
        )
      )[0]!.t.getTime();
    const before = await lastSeen();
    ctx.clock.advance(30_000);
    await get("/v1/me", cookie);
    expect(await lastSeen()).toBe(before);
    ctx.clock.advance(60_000);
    await get("/v1/me", cookie);
    expect(await lastSeen()).toBeGreaterThan(before);
  });

  it("lists only your own sessions and marks the current one", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const laptop = await signIn(email);
    await signIn(email);
    await signIn(uniqueEmail()); // someone else
    const res = await get("/v1/sessions", laptop.cookie);
    expect(res.statusCode).toBe(200);
    const { sessions } = res.json();
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(sessions[0].deviceLabel).toBe("Chrome on Windows");
  });

  it("signs out this device only", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const a = await signIn(email);
    const b = await signIn(email);
    const res = await post("/v1/auth/sign-out", undefined, a.cookie);
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toMatch(
      /__Host-session=;.*Max-Age=0|Expires=Thu, 01 Jan 1970/,
    );
    expect((await get("/v1/me", a.cookie)).statusCode).toBe(401);
    expect((await get("/v1/me", b.cookie)).statusCode).toBe(200);
  });

  it("signs out every device of this account and no one else's", async () => {
    ctx = dbTestApp();
    const email = uniqueEmail();
    const a = await signIn(email);
    const b = await signIn(email);
    const other = await signIn(uniqueEmail());
    expect((await post("/v1/auth/sign-out-all", undefined, a.cookie)).statusCode).toBe(204);
    expect((await get("/v1/me", a.cookie)).statusCode).toBe(401);
    expect((await get("/v1/me", b.cookie)).statusCode).toBe(401);
    expect((await get("/v1/me", other.cookie)).statusCode).toBe(200);
  });
});

describe("providers", () => {
  it("hides Google when it is not configured", async () => {
    ctx = dbTestApp();
    expect((await get("/v1/auth/providers")).json()).toEqual({ google: false });
    expect((await get("/v1/auth/google/start")).statusCode).toBe(404);
  });
});
