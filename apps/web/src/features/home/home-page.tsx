import { Link } from "react-router";
import { useMe } from "../../shared/hooks/use-me";
import { Page } from "../../shared/ui/page";

/** Placeholder until the real home page. */
export function HomePage() {
  const me = useMe();
  return (
    <Page title="Lock things away until the time is right">
      <p className="text-stone-600">
        Passwords, notes and small files that can't be opened early, not even by you.
      </p>
      <Link to="/notes/new" className="font-medium underline underline-offset-4">
        Lock a note for someone, no account needed
      </Link>
      {me.isSuccess &&
        (me.data ? (
          <Link to="/account" className="font-medium underline underline-offset-4">
            Your account
          </Link>
        ) : (
          <Link to="/sign-in" className="font-medium underline underline-offset-4">
            Sign in
          </Link>
        ))}
    </Page>
  );
}
