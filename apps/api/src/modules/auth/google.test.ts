import { afterEach, describe, expect, it } from "vitest";
import { dbTestApp, SESSION_COOKIE, uniqueEmail, WEB_ORIGIN } from "../../test/helpers";
import type { GoogleProfile, GoogleSignIn, OidcChecks } from "./google";

const OIDC_COOKIE = "__Host-oidc";

/** Stands in for Google: hands out fixed checks and returns whichever profile the test sets. */
type FakeGoogle = GoogleSignIn & { profile: GoogleProfile | null };

function fakeGoogle(): FakeGoogle {
  const fake: FakeGoogle = {
    profile: null as GoogleProfile | null,
    async start() {
      const checks: OidcChecks = { state: "state-1", nonce: "nonce-1", codeVerifier: "verifier-1" };
      return { url: "https://accounts.example/auth?state=state-1", checks };
    },
    async finish(callbackUrl: URL, checks: OidcChecks) {
      if (callbackUrl.searchParams.get("state") !== checks.state) throw new Error("state mismatch");
      if (!fake.profile) throw new Error("no profile");
      return fake.profile;
    },
  };
  return fake;
}

let ctx: ReturnType<typeof dbTestApp>;
let google: ReturnType<typeof fakeGoogle>;
afterEach(async () => {
  await ctx?.app.close();
});

function setup() {
  google = fakeGoogle();
  ctx = dbTestApp({ google });
}

async function start() {
  const res = await ctx.app.inject({ method: "GET", url: "/v1/auth/google/start" });
  return { res, checks: res.cookies.find((c) => c.name === OIDC_COOKIE)?.value };
}

function callback(query: string, oidcCookie?: string) {
  return ctx.app.inject({
    method: "GET",
    url: `/v1/auth/google/callback?${query}`,
    cookies: oidcCookie ? { [OIDC_COOKIE]: oidcCookie } : {},
  });
}

async function signInWithGoogle(profile: GoogleProfile) {
  google.profile = profile;
  const { checks } = await start();
  const res = await callback("state=state-1&code=abc", checks);
  const session = res.cookies.find((c) => c.name === SESSION_COOKIE)?.value;
  return { res, session };
}

async function meFor(session: string | undefined) {
  return ctx.app.inject({
    method: "GET",
    url: "/v1/me",
    cookies: session ? { [SESSION_COOKIE]: session } : {},
  });
}

describe("Google sign-in", () => {
  it("shows Google as a sign-in option when configured", async () => {
    setup();
    const res = await ctx.app.inject({ method: "GET", url: "/v1/auth/providers" });
    expect(res.json()).toEqual({ google: true });
  });

  it("sends the browser to Google with its checks kept in a short-lived cookie", async () => {
    setup();
    const { res } = await start();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://accounts.example/auth?state=state-1");
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/__Host-oidc=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    // Lax, because the browser comes back from Google, another site.
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("creates an account for a new verified Google user and signs in", async () => {
    setup();
    const email = uniqueEmail();
    const { res, session } = await signInWithGoogle({
      subject: "g-new",
      email,
      emailVerified: true,
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/account`);
    expect((await meFor(session)).json()).toMatchObject({ email });
  });

  it("joins the existing email account with the same verified address", async () => {
    setup();
    const email = uniqueEmail();
    const headers = { origin: WEB_ORIGIN };
    await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/email-link",
      payload: { email },
      headers,
    });
    const token = ctx.mailer.sent[0]!.text.match(/#token=([A-Za-z0-9_-]{43})/)![1];
    const byEmail = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/email-link/verify",
      payload: { token },
      headers,
    });

    const { session } = await signInWithGoogle({
      subject: `g-${email}`,
      email: email.toUpperCase(),
      emailVerified: true,
    });
    expect((await meFor(session)).json().id).toBe(byEmail.json().id);
  });

  it("finds a returning user by Google ID even after their email changed at Google", async () => {
    setup();
    const subject = `g-${uniqueEmail()}`;
    const first = await signInWithGoogle({ subject, email: uniqueEmail(), emailVerified: true });
    const second = await signInWithGoogle({ subject, email: uniqueEmail(), emailVerified: true });
    expect((await meFor(second.session)).json().id).toBe((await meFor(first.session)).json().id);
  });

  it("refuses an email Google has not verified", async () => {
    setup();
    const { res, session } = await signInWithGoogle({
      subject: "g-unverified",
      email: uniqueEmail(),
      emailVerified: false,
    });
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in?error=google`);
    expect(session).toBeUndefined();
  });

  it("refuses a callback without the checks cookie or with the wrong state", async () => {
    setup();
    google.profile = { subject: "g-x", email: uniqueEmail(), emailVerified: true };
    const { checks } = await start();
    for (const res of [
      await callback("state=state-1&code=abc"),
      await callback("state=forged&code=abc", checks),
    ]) {
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(`${WEB_ORIGIN}/sign-in?error=google`);
      expect(res.cookies.find((c) => c.name === SESSION_COOKIE)).toBeUndefined();
    }
  });
});
