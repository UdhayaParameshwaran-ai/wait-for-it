import {
  acceptedSchema,
  authProvidersSchema,
  emailLinkRequestSchema,
  meSchema,
  sessionListSchema,
  verifyEmailLinkRequestSchema,
} from "@wfi/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AuthService } from "./auth.service";
import { authOf, clearSessionCookie, contextOf, requireAuth, setSessionCookie } from "./session";

/** Tighter than the global limit: each request may send an email. */
const emailLinkLimit = { rateLimit: { max: 10, timeWindow: "15 minutes" } };
const verifyLimit = { rateLimit: { max: 20, timeWindow: "15 minutes" } };

export const authRoutes =
  (service: AuthService, options: { googleEnabled: boolean }): FastifyPluginAsyncZod =>
  async (app) => {
    const authenticated = { preHandler: requireAuth(service) };

    app.get(
      "/v1/auth/providers",
      { schema: { response: { 200: authProvidersSchema } } },
      async () => ({
        google: options.googleEnabled,
      }),
    );

    app.post(
      "/v1/auth/email-link",
      {
        config: emailLinkLimit,
        schema: { body: emailLinkRequestSchema, response: { 202: acceptedSchema } },
      },
      async (request, reply) => {
        await service.requestEmailLink(request.body.email);
        return reply.code(202).send({ ok: true });
      },
    );

    app.post(
      "/v1/auth/email-link/verify",
      {
        config: verifyLimit,
        schema: { body: verifyEmailLinkRequestSchema, response: { 200: meSchema } },
      },
      async (request, reply) => {
        const { sessionToken, me } = await service.verifyEmailLink(
          request.body.token,
          contextOf(request),
        );
        setSessionCookie(reply, sessionToken, service.sessionMaxAgeSeconds);
        return me;
      },
    );

    app.post("/v1/auth/sign-out", authenticated, async (request, reply) => {
      await service.signOut(authOf(request), contextOf(request));
      clearSessionCookie(reply);
      return reply.code(204).send();
    });

    app.post("/v1/auth/sign-out-all", authenticated, async (request, reply) => {
      await service.signOutEverywhere(authOf(request), contextOf(request));
      clearSessionCookie(reply);
      return reply.code(204).send();
    });

    app.get(
      "/v1/me",
      { ...authenticated, schema: { response: { 200: meSchema } } },
      async (request) => service.me(authOf(request)),
    );

    app.get(
      "/v1/sessions",
      { ...authenticated, schema: { response: { 200: sessionListSchema } } },
      async (request) => ({
        sessions: await service.listSessions(authOf(request)),
      }),
    );
  };
