import cookie from "@fastify/cookie";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { Db } from "@wfi/db";
import type { Clock, Logger, Mailer, ObjectStore } from "@wfi/server";
import Fastify, { type FastifyBaseLogger } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { authRoutes } from "./modules/auth/auth.routes";
import { createAuthService } from "./modules/auth/auth.service";
import type { GoogleSignIn } from "./modules/auth/google";
import { googleRoutes } from "./modules/auth/google.routes";
import { healthRoutes } from "./modules/health/health.routes";
import { accountsRoutes } from "./modules/accounts/accounts.routes";
import { createAccountsService } from "./modules/accounts/accounts.service";
import { emergencyRoutes } from "./modules/emergency/emergency.routes";
import { createEmergencyService } from "./modules/emergency/emergency.service";
import { notesRoutes } from "./modules/notes/notes.routes";
import { createNotesService } from "./modules/notes/notes.service";
import { vaultRoutes } from "./modules/vault/vault.routes";
import { createVaultService } from "./modules/vault/vault.service";
import { registerErrorHandler } from "./plugins/error-handler";
import { registerOriginCheck } from "./plugins/origin-check";
import { generateRequestId, registerRequestId } from "./plugins/request-id";
import { registerSecurity } from "./plugins/security";

export type AppConfig = {
  isProduction: boolean;
  /** The web app's origin: used in emailed links and allowed by the origin check. */
  appOrigin: string;
  corsOrigins: string[];
  rateLimitPerMinute: number;
  /** Proxies whose X-Forwarded-For is believed. Empty: the direct address is the visitor. */
  trustedProxies: string[];
  signInLinkMinutes: number;
  sessionMaxAgeDays: number;
  sessionIdleDays: number;
  vault: {
    maxFileBytes: number;
    quotaBytes: number;
    minLockDays: number;
    maxLockDays: number;
    uploadLinkMinutes: number;
  };
  emergency: {
    /** The valid reasons for asking to open an item early. Change them in settings, not code. */
    reasons: { id: string; label: string }[];
    /** Hours between an approval and the release. */
    waitHours: number;
    /** Hours within which a request is answered. */
    answerHours: number;
    /** People who may review requests (lowercase). Nobody reviews their own items. */
    reviewerEmails: string[];
  };
  notes: {
    /** The biggest encrypted message accepted. */
    maxBytes: number;
    /** How long a note lives after it is first opened. */
    openedDays: number;
    /** How long a note that nobody opened lives after its reveal. */
    unopenedDays: number;
    /** The wait before a deletion happens, during which it can be cancelled. */
    deletionWaitDays: number;
    createsPerHour: number;
  };
  /** The public half of the escrow key, given to browsers to protect our spare copy of T. */
  escrow: { keyId: string; publicKey: string };
};

export type AppDeps = {
  config: AppConfig;
  logger: Logger;
  database: { db: Db; ping(): Promise<void> };
  mailer: Mailer;
  storage: ObjectStore;
  clock: Clock;
  /** Absent when Google sign-in is not configured. */
  google?: GoogleSignIn;
};

export function buildApp(deps: AppDeps) {
  const app = Fastify({
    loggerInstance: deps.logger as FastifyBaseLogger,
    genReqId: generateRequestId,
    requestIdLogLabel: "requestId",
    disableRequestLogging: true,
    bodyLimit: 256 * 1024,
    trustProxy: deps.config.trustedProxies.length > 0 ? deps.config.trustedProxies : false,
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
  registerOriginCheck(app, [deps.config.appOrigin, ...deps.config.corsOrigins]);
  app.register(cookie);
  app.decorateRequest("auth", null);

  if (!deps.config.isProduction) {
    app.register(swagger, {
      openapi: { info: { title: "Wait For It API", version: "1" } },
      transform: jsonSchemaTransform,
    });
    app.register(swaggerUi, { routePrefix: "/docs" });
  }

  app.register(healthRoutes(deps.database));

  const auth = createAuthService({
    db: deps.database.db,
    clock: deps.clock,
    mailer: deps.mailer,
    logger: deps.logger,
    config: deps.config,
  });
  app.register(authRoutes(auth, { googleEnabled: deps.google !== undefined }));
  app.register(googleRoutes(auth, deps.google, deps.config.appOrigin));

  const accounts = createAccountsService({ db: deps.database.db, clock: deps.clock });
  app.register(accountsRoutes(auth, accounts));

  const vault = createVaultService({
    db: deps.database.db,
    clock: deps.clock,
    storage: deps.storage,
    config: deps.config,
    requireVaultPassword: accounts.requireVaultPassword,
  });
  app.register(vaultRoutes(auth, vault));

  const emergencyService = createEmergencyService({
    db: deps.database.db,
    clock: deps.clock,
    mailer: deps.mailer,
    logger: deps.logger,
    config: deps.config,
    requireVaultPassword: accounts.requireVaultPassword,
  });
  app.register(emergencyRoutes(auth, emergencyService));

  const notes = createNotesService({
    db: deps.database.db,
    clock: deps.clock,
    config: deps.config,
  });
  app.register(notesRoutes(notes, { createsPerHour: deps.config.notes.createsPerHour }));

  return app;
}
