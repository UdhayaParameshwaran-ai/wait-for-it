import { UnauthenticatedError } from "@wfi/server";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Authenticated, AuthService } from "./auth.service";

/** __Host- means: Secure, Path=/, no Domain. Browsers refuse to let other sites or subdomains set it. */
export const SESSION_COOKIE = "__Host-session";

declare module "fastify" {
  interface FastifyRequest {
    auth: Authenticated | null;
  }
}

export function setSessionCookie(reply: FastifyReply, token: string, maxAgeSeconds: number) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
  });
}

/** A preHandler that lets the request through only with a valid session. */
export const requireAuth = (service: AuthService) => async (request: FastifyRequest) => {
  request.auth = await service.authenticate(request.cookies[SESSION_COOKIE]);
  if (!request.auth) throw new UnauthenticatedError("Please sign in.");
};

export function authOf(request: FastifyRequest): Authenticated {
  if (!request.auth) throw new UnauthenticatedError("Please sign in.");
  return request.auth;
}

export function contextOf(request: FastifyRequest) {
  return { requestId: request.id, userAgent: request.headers["user-agent"] };
}
