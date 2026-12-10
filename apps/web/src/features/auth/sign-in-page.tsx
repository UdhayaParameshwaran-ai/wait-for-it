import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { fetchProviders, requestEmailLink } from "../../shared/api/auth";
import { messageFor } from "../../shared/api/client";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";

export function SignInPage() {
  const [email, setEmail] = useState("");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const providers = useQuery({
    queryKey: ["auth-providers"],
    queryFn: ({ signal }) => fetchProviders(signal),
  });
  const send = useMutation({
    mutationFn: requestEmailLink,
    // The address goes in router state, never in the URL.
    onSuccess: () => navigate("/sign-in/check-email", { state: { email } }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    send.mutate(email.trim());
  }

  return (
    <Page title="Sign in">
      <p className="text-stone-600">
        No password to remember: we email you a link that signs you in.
      </p>
      {params.get("error") === "google" && (
        <Alert>Signing in with Google didn't work. Try again or use your email.</Alert>
      )}
      {send.isError && <Alert>{messageFor(send.error)}</Alert>}
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="email" className="text-sm font-medium">
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 focus:border-stone-900 focus:outline-none"
        />
        <Button type="submit" disabled={send.isPending}>
          {send.isPending ? "Sending…" : "Email me a sign-in link"}
        </Button>
      </form>
      {providers.data?.google && (
        <>
          <div className="text-center text-sm text-stone-500">or</div>
          {/* A full page visit, because the browser goes to Google and back. */}
          <a
            href="/v1/auth/google/start"
            className="rounded-md border border-stone-300 bg-white px-4 py-2 text-center text-sm font-medium hover:bg-stone-100"
          >
            Continue with Google
          </a>
        </>
      )}
    </Page>
  );
}
