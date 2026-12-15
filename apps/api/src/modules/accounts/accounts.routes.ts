import {
  changeVaultPasswordRequestSchema,
  recoveryCheckRequestSchema,
  resetVaultPasswordRequestSchema,
  vaultKeysSchema,
  vaultSetupRequestSchema,
} from "@wfi/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AuthService } from "../auth/auth.service";
import { authOf, contextOf, requireAuth } from "../auth/session";
import type { AccountsService } from "./accounts.service";

/** Password guesses are slow to check and must stay rare. */
const passwordLimit = { rateLimit: { max: 10, timeWindow: "15 minutes" } };

export const accountsRoutes =
  (auth: AuthService, service: AccountsService): FastifyPluginAsyncZod =>
  async (app) => {
    app.addHook("preHandler", requireAuth(auth));

    app.post(
      "/v1/vault/setup",
      { schema: { body: vaultSetupRequestSchema } },
      async (request, reply) => {
        await service.setUp(authOf(request), request.body, contextOf(request));
        return reply.code(201).send();
      },
    );

    app.get("/v1/vault/keys", { schema: { response: { 200: vaultKeysSchema } } }, async (request) =>
      service.getKeys(authOf(request)),
    );

    app.put(
      "/v1/vault/password",
      { config: passwordLimit, schema: { body: changeVaultPasswordRequestSchema } },
      async (request, reply) => {
        await service.changePassword(authOf(request), request.body, contextOf(request));
        return reply.code(204).send();
      },
    );

    app.post(
      "/v1/vault/password/reset",
      { config: passwordLimit, schema: { body: resetVaultPasswordRequestSchema } },
      async (request, reply) => {
        await service.resetPassword(authOf(request), request.body, contextOf(request));
        return reply.code(204).send();
      },
    );

    app.post(
      "/v1/vault/recovery-check",
      { config: passwordLimit, schema: { body: recoveryCheckRequestSchema } },
      async (request, reply) => {
        await service.recordRecoveryCheck(
          authOf(request),
          request.body.recoveryProof,
          contextOf(request),
        );
        return reply.code(204).send();
      },
    );
  };
