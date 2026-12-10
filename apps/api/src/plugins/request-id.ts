import { newId } from "@wfi/server";
import type { FastifyInstance, RawRequestDefaultExpression } from "fastify";

const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Reuses a caller's request id only if it is safe to put in logs. */
export function generateRequestId(req: RawRequestDefaultExpression): string {
  const incoming = req.headers["x-request-id"];
  return typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming) ? incoming : newId();
}

export function registerRequestId(app: FastifyInstance) {
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });
}
