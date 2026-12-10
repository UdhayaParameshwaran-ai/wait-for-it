import { Link, useLocation } from "react-router";
import { Page } from "../../shared/ui/page";

export function CheckEmailPage() {
  const email = (useLocation().state as { email?: string } | null)?.email;
  return (
    <Page title="Check your email">
      <p className="text-stone-600">
        We sent a sign-in link
        {email ? (
          <>
            {" "}
            to <strong className="text-stone-900">{email}</strong>
          </>
        ) : null}
        . It works once and expires in 15 minutes.
      </p>
      <p className="text-sm text-stone-500">
        Nothing arrived? Check spam, or{" "}
        <Link to="/sign-in" className="underline underline-offset-4">
          send another link
        </Link>
        .
      </p>
    </Page>
  );
}
