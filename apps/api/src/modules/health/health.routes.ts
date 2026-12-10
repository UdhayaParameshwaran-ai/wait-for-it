import { healthSchema, problemSchema } from "@wfi/contracts";
import { ServiceUnavailableError } from "@wfi/server";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

export type HealthDeps = {
  ping(): Promise<void>;
};

export const healthRoutes =
  (deps: HealthDeps): FastifyPluginAsyncZod =>
  async (app) => {
    // Uptime checks call these often, so they are never rate-limited.
    const config = { rateLimit: false } as const;

    app.get("/health/live", { config, schema: { response: { 200: healthSchema } } }, async () => ({
      status: "ok" as const,
    }));

    app.get(
      "/health/ready",
      { config, schema: { response: { 200: healthSchema, 503: problemSchema } } },
      async (request) => {
        try {
          await deps.ping();
        } catch (error) {
          request.log.warn({ err: error }, "database not reachable");
          throw new ServiceUnavailableError("Database not reachable");
        }
        return { status: "ok" as const };
      },
    );
  };
