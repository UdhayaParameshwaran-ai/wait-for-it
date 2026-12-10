import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { Logger } from "@wfi/server";
import Fastify, { type FastifyBaseLogger } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { healthRoutes, type HealthDeps } from "./modules/health/health.routes";
import { registerErrorHandler } from "./plugins/error-handler";
import { generateRequestId, registerRequestId } from "./plugins/request-id";
import { registerSecurity } from "./plugins/security";

export type AppConfig = {
  isProduction: boolean;
  corsOrigins: string[];
  rateLimitPerMinute: number;
};

export type AppDeps = {
  config: AppConfig;
  logger: Logger;
  database: HealthDeps;
};

export function buildApp(deps: AppDeps) {
  const app = Fastify({
    loggerInstance: deps.logger as FastifyBaseLogger,
    genReqId: generateRequestId,
    requestIdLogLabel: "requestId",
    disableRequestLogging: true,
    bodyLimit: 256 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  registerRequestId(app);
  registerErrorHandler(app);

  // One log line per request, without bodies or query strings.
  app.addHook("onResponse", async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? "unmatched",
        status: reply.statusCode,
        ms: Math.round(reply.elapsedTime),
      },
      "request",
    );
  });

  registerSecurity(app, deps.config);

  if (!deps.config.isProduction) {
    app.register(swagger, {
      openapi: { info: { title: "Wait For It API", version: "1" } },
      transform: jsonSchemaTransform,
    });
    app.register(swaggerUi, { routePrefix: "/docs" });
  }

  app.register(healthRoutes(deps.database));

  return app;
}
