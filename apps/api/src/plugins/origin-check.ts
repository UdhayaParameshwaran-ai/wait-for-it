import { ForbiddenError } from "@wfi/server";
import type { FastifyInstance } from "fastify";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses any state-changing request whose Origin is not one of ours. Together with
 * SameSite=Strict cookies this stops other sites from acting as a signed-in user.
 * Browsers always send Origin on these requests, so a missing one is refused too.
 */
export function registerOriginCheck(app: FastifyInstance, allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins);
  app.addHook("onRequest", async (request) => {
    if (SAFE_METHODS.has(request.method) || !request.url.startsWith("/v1/")) return;
    const origin = request.headers.origin;
    if (!origin || !allowed.has(origin)) throw new ForbiddenError("Request origin not allowed");
  });
}
