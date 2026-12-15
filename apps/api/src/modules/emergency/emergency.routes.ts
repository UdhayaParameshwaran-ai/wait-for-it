import {
  createEmergencyRequestSchema,
  emergencyMessageRequestSchema,
  emergencyOptionsSchema,
  emergencyRequestViewSchema,
  itemEmergencySchema,
  reviewDecisionRequestSchema,
  reviewDetailSchema,
  reviewQueueSchema,
  timeShareReleaseSchema,
} from "@wfi/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AuthService } from "../auth/auth.service";
import { authOf, contextOf, requireAuth } from "../auth/session";
import type { EmergencyService } from "./emergency.service";

const params = z.object({ id: z.uuid() });

export const emergencyRoutes =
  (auth: AuthService, service: EmergencyService): FastifyPluginAsyncZod =>
  async (app) => {
    app.addHook("preHandler", requireAuth(auth));

    app.get(
      "/v1/emergency/options",
      { schema: { response: { 200: emergencyOptionsSchema } } },
      async () => service.options(),
    );

    // The owner's side.
    app.post(
      "/v1/vault/items/:id/emergency",
      {
        // Needs the vault password again, so guessing it here is limited like everywhere else.
        config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
        schema: {
          params,
          body: createEmergencyRequestSchema,
          response: { 201: emergencyRequestViewSchema },
        },
      },
      async (request, reply) =>
        reply
          .code(201)
          .send(
            await service.request(
              authOf(request),
              request.params.id,
              request.body,
              contextOf(request),
            ),
          ),
    );

    app.get(
      "/v1/vault/items/:id/emergency",
      { schema: { params, response: { 200: itemEmergencySchema } } },
      async (request) => service.view(authOf(request), request.params.id),
    );

    app.post(
      "/v1/vault/items/:id/emergency/messages",
      { schema: { params, body: emergencyMessageRequestSchema } },
      async (request, reply) => {
        await service.addMessage(authOf(request), request.params.id, request.body.message);
        return reply.code(201).send();
      },
    );

    app.delete("/v1/vault/items/:id/emergency", { schema: { params } }, async (request, reply) => {
      await service.cancel(authOf(request), request.params.id, contextOf(request));
      return reply.code(204).send();
    });

    app.get(
      "/v1/vault/items/:id/time-share",
      { schema: { params, response: { 200: timeShareReleaseSchema } } },
      async (request) => service.timeShare(authOf(request), request.params.id, contextOf(request)),
    );

    // The reviewer's side. Only people on the reviewer list get past the service's check.
    app.get(
      "/v1/review/requests",
      { schema: { response: { 200: reviewQueueSchema } } },
      async (request) => service.queue(authOf(request)),
    );

    app.get(
      "/v1/review/requests/:id",
      { schema: { params, response: { 200: reviewDetailSchema } } },
      async (request) => service.detail(authOf(request), request.params.id),
    );

    app.post(
      "/v1/review/requests/:id/messages",
      { schema: { params, body: emergencyMessageRequestSchema } },
      async (request, reply) => {
        await service.ask(authOf(request), request.params.id, request.body.message);
        return reply.code(201).send();
      },
    );

    app.post(
      "/v1/review/requests/:id/decision",
      { schema: { params, body: reviewDecisionRequestSchema } },
      async (request, reply) => {
        await service.decide(authOf(request), request.params.id, request.body, contextOf(request));
        return reply.code(204).send();
      },
    );
  };
