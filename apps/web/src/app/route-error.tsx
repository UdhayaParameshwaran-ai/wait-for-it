import { isRouteErrorResponse, Link, useRouteError } from "react-router";
import { ApiError, messageFor } from "../shared/api/client";

/** Shown when a page fails. Never shows raw error text; shows a request id to quote to support. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const requestId = error instanceof ApiError ? error.requestId : undefined;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">
        {notFound ? "Page not found" : "Something went wrong"}
      </h1>
      <p className="text-stone-600">
        {notFound ? "That address doesn't lead anywhere." : messageFor(error)}
      </p>
      {requestId && (
        <p className="text-sm text-stone-500">
          If you contact us, quote this reference: <code className="font-mono">{requestId}</code>
        </p>
      )}
      <Link to="/" className="text-stone-900 underline underline-offset-4">
        Go to the home page
      </Link>
    </main>
  );
}
