import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { verifyEmailLink } from "../../shared/api/auth";
import { ApiError, messageFor } from "../../shared/api/client";
import { meQueryKey } from "../../shared/hooks/use-me";
import { Alert } from "../../shared/ui/alert";
import { Page } from "../../shared/ui/page";

/** Takes the token from the link's #fragment, removes it from the address bar, and signs in. */
export function LinkPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token"));
  const [error, setError] = useState<string | null>(
    token
      ? null
      : "This sign-in link is incomplete. Copy the whole link from the email, or ask for a new one.",
  );
  const started = useRef(false);

  useEffect(() => {
    // Keep the token out of the address bar, history and screenshots.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token || started.current) return; // React runs effects twice in development
    started.current = true;
    verifyEmailLink(token)
      .then((me) => {
        queryClient.setQueryData(meQueryKey, me);
        navigate("/account", { replace: true });
      })
      .catch((e: unknown) =>
        setError(e instanceof ApiError && e.status === 401 ? e.message : messageFor(e)),
      );
  }, [token, navigate, queryClient]);

  return (
    <Page title={error ? "Sign-in link didn't work" : "Signing you in…"}>
      {error && (
        <>
          <Alert>{error}</Alert>
          <Link to="/sign-in" className="underline underline-offset-4">
            Get a new sign-in link
          </Link>
        </>
      )}
    </Page>
  );
}
