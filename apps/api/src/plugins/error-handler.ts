import { ErrorCode, type FieldError, type Problem } from "@wfi/contracts";
import { AppError, ValidationError } from "@wfi/server";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";

function problemType(code: ErrorCode): string {
  return `urn:waitforit:error:${code.toLowerCase().replaceAll("_", "-")}`;
}

export function sendProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: ErrorCode,
  title: string,
  errors?: FieldError[],
) {
  const problem: Problem = { type: problemType(code), title, status, code, requestId: request.id };
  if (errors) problem.errors = errors;
  return reply.code(status).type("application/problem+json").send(problem);
}

function fieldName(instancePath: string, fallback: string): string {
  const path = instancePath.replace(/^\//, "").replaceAll("/", ".");
  return path || fallback;
}

export function registerErrorHandler(app: FastifyInstance) {
  app.setNotFoundHandler((request, reply) =>
    sendProblem(request, reply, 404, ErrorCode.NotFound, "Not found"),
  );

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const errors = error.validation.map((issue) => ({
        field: fieldName(
          issue.instancePath,
          String(issue.params?.["key"] ?? error.validationContext ?? ""),
        ),
        message: issue.message ?? "Invalid value",
      }));
      return sendProblem(
        request,
        reply,
        400,
        ErrorCode.ValidationFailed,
        "Some fields are invalid",
        errors,
      );
    }

    if (error instanceof AppError) {
      const fieldErrors = error instanceof ValidationError ? error.fieldErrors : undefined;
      return sendProblem(request, reply, error.status, error.code, error.message, fieldErrors);
    }

    // Errors raised by Fastify itself, such as a malformed body or one that is too large.
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return sendProblem(
        request,
        reply,
        error.statusCode,
        ErrorCode.ValidationFailed,
        "The request could not be processed",
      );
    }

    request.log.error({ err: error }, "unexpected error");
    return sendProblem(request, reply, 500, ErrorCode.Internal, "Something went wrong");
  });
}
