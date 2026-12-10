import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { RateLimitedError } from "@wfi/server";
import type { FastifyInstance } from "fastify";

export type SecurityOptions = {
  appOrigin: string;
  corsOrigins: string[];
  rateLimitPerMinute: number;
};

/** Registered at the top level, so every route gets these, including ones added later. */
export function registerSecurity(app: FastifyInstance, options: SecurityOptions) {
  app.register(helmet, {
    hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  });
  app.register(cors, {
    // Our own web app, plus any extra origins (such as a separate admin app).
    origin: [options.appOrigin, ...options.corsOrigins],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  });
  app.register(rateLimit, {
    max: options.rateLimitPerMinute,
    timeWindow: "1 minute",
    errorResponseBuilder: () => new RateLimitedError(),
  });
}
