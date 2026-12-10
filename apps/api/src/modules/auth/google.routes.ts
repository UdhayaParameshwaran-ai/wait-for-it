import { NotFoundError } from "@wfi/server";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import type { AuthService } from "./auth.service";
import type { GoogleSignIn, OidcChecks } from "./google";
import { contextOf, setSessionCookie } from "./session";

const OIDC_COOKIE = "__Host-oidc";
const checksSchema = z.object({ state: z.string(), nonce: z.string(), codeVerifier: z.string() });

/**
 * Browser-facing redirects, not JSON: the person is sent to Google and back.
 * Any failure sends them to the sign-in page with a general error, never details.
 */
export const googleRoutes =
  (service: AuthService, google: GoogleSignIn | undefined, appOrigin: string): FastifyPluginAsync =>
  async (app) => {
    const cookieOptions = {
      httpOnly: true,
      secure: true,
      // Lax so the cookie comes back with the redirect from Google, another site.
      sameSite: "lax" as const,
      path: "/",
    };

    app.get("/v1/auth/google/start", async (_request, reply) => {
      if (!google) throw new NotFoundError("Not found");
      const { url, checks } = await google.start();
      const value = Buffer.from(JSON.stringify(checks)).toString("base64url");
      reply.setCookie(OIDC_COOKIE, value, { ...cookieOptions, maxAge: 10 * 60 });
      return reply.redirect(url, 302);
    });

    app.get("/v1/auth/google/callback", async (request, reply) => {
      if (!google) throw new NotFoundError("Not found");
      const raw = request.cookies[OIDC_COOKIE];
      reply.clearCookie(OIDC_COOKIE, cookieOptions);
      try {
        if (!raw) throw new Error("missing sign-in checks cookie");
        const checks: OidcChecks = checksSchema.parse(
          JSON.parse(Buffer.from(raw, "base64url").toString()),
        );
        const profile = await google.finish(new URL(request.url, appOrigin), checks);
        const { sessionToken } = await service.signInWithGoogle(profile, contextOf(request));
        setSessionCookie(reply, sessionToken, service.sessionMaxAgeSeconds);
        return reply.redirect(`${appOrigin}/account`, 302);
      } catch (error) {
        request.log.warn({ err: error }, "google sign-in failed");
        return reply.redirect(`${appOrigin}/sign-in?error=google`, 302);
      }
    });
  };
