import {
  commitItemRequestSchema,
  contentLinkSchema,
  createItemRequestSchema,
  createItemResponseSchema,
  lockOptionsSchema,
  vaultItemDetailSchema,
  vaultItemListSchema,
} from "@wfi/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AuthService } from "../auth/auth.service";
import { authOf, contextOf, requireAuth } from "../auth/session";
import type { VaultService } from "./vault.service";

const params = z.object({ id: z.uuid() });

export const vaultRoutes =
  (auth: AuthService, service: VaultService): FastifyPluginAsyncZod =>
  async (app) => {
    app.addHook("preHandler", requireAuth(auth));

    app.get(
      "/v1/vault/lock-options",
      { schema: { response: { 200: lockOptionsSchema } } },
      async (request) => service.lockOptions(authOf(request)),
    );

    app.post(
      "/v1/vault/items",
      { schema: { body: createItemRequestSchema, response: { 201: createItemResponseSchema } } },
      async (request, reply) =>
        reply.code(201).send(await service.create(authOf(request), request.body.sizeBytes)),
    );

    app.post(
      "/v1/vault/items/:id/commit",
      { schema: { params, body: commitItemRequestSchema } },
      async (request, reply) => {
        await service.commit(authOf(request), request.params.id, request.body, contextOf(request));
        return reply.code(204).send();
      },
    );

    app.get(
      "/v1/vault/items",
      { schema: { response: { 200: vaultItemListSchema } } },
      async (request) => service.list(authOf(request)),
    );

    app.get(
      "/v1/vault/items/:id",
      { schema: { params, response: { 200: vaultItemDetailSchema } } },
      async (request) => service.detail(authOf(request), request.params.id),
    );

    app.get(
      "/v1/vault/items/:id/content",
      { schema: { params, response: { 200: contentLinkSchema } } },
      async (request) =>
        service.contentLink(authOf(request), request.params.id, contextOf(request)),
    );
  };
