import {
  createNoteRequestSchema,
  createNoteResponseSchema,
  deletionScheduleSchema,
  noteManageSchema,
  noteOptionsSchema,
  noteTokenRequestSchema,
  noteViewSchema,
} from "@wfi/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { contextOf } from "../auth/session";
import type { NotesService } from "./notes.service";

const params = z.object({ id: z.uuid() });

/**
 * Notes need no account on either side. What protects them is the key in the link (never sent
 * here), the time-lock, and for the sender a private delete token. So every route is limited.
 */
export const notesRoutes =
  (service: NotesService, limits: { createsPerHour: number }): FastifyPluginAsyncZod =>
  async (app) => {
    app.post(
      "/v1/notes",
      {
        config: { rateLimit: { max: limits.createsPerHour, timeWindow: "1 hour" } },
        schema: { body: createNoteRequestSchema, response: { 201: createNoteResponseSchema } },
      },
      async (request, reply) =>
        reply.code(201).send(await service.create(request.body, contextOf(request))),
    );

    app.get("/v1/notes/options", { schema: { response: { 200: noteOptionsSchema } } }, async () =>
      service.options(),
    );

    app.get(
      "/v1/notes/:id",
      {
        config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
        schema: { params, response: { 200: noteViewSchema } },
      },
      async (request) => service.view(request.params.id),
    );

    // The sender's side, proven by the delete token. Slow to guess, and made slower still.
    const senderLimit = { rateLimit: { max: 20, timeWindow: "15 minutes" } };

    app.post(
      "/v1/notes/:id/manage",
      {
        config: senderLimit,
        schema: { params, body: noteTokenRequestSchema, response: { 200: noteManageSchema } },
      },
      async (request) => service.manage(request.params.id, request.body.deleteToken),
    );

    app.post(
      "/v1/notes/:id/deletion",
      {
        config: senderLimit,
        schema: { params, body: noteTokenRequestSchema, response: { 200: deletionScheduleSchema } },
      },
      async (request) =>
        service.requestDeletion(request.params.id, request.body.deleteToken, contextOf(request)),
    );

    app.post(
      "/v1/notes/:id/deletion/cancel",
      { config: senderLimit, schema: { params, body: noteTokenRequestSchema } },
      async (request, reply) => {
        await service.cancelDeletion(
          request.params.id,
          request.body.deleteToken,
          contextOf(request),
        );
        return reply.code(204).send();
      },
    );
  };
