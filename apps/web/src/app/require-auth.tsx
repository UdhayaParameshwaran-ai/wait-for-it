import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useMe } from "../shared/hooks/use-me";

/** Shows its children only when signed in; otherwise sends the person to sign in. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  if (me.isPending) return null;
  if (me.isError) throw me.error;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  return children;
}
