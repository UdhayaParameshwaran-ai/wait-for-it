import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { fetchSessions, signOut, signOutEverywhere } from "../../shared/api/auth";
import { messageFor } from "../../shared/api/client";
import { useVault } from "../../shared/crypto/vault-context";
import { meQueryKey, useMe } from "../../shared/hooks/use-me";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { RecoveryCodeCheck } from "./recovery-code-check";
import { VaultPasswordForm } from "./vault-password-form";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function AccountPage() {
  const me = useMe().data;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const vault = useVault();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: ({ signal }) => fetchSessions(signal),
  });

  const leave = useMutation({
    mutationFn: (everywhere: boolean) => (everywhere ? signOutEverywhere() : signOut()),
    onSuccess: async () => {
      await vault.lock();
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      navigate("/sign-in", { replace: true });
    },
  });

  if (!me) return null;

  return (
    <Page title="Your account">
      <section className="flex flex-col gap-1">
        <p className="text-sm text-stone-500">Signed in as</p>
        <p className="font-medium">{me.email}</p>
        <p className="text-sm text-stone-600">
          {me.vaultSetUp ? "Your vault is set up." : "You haven't set up your vault yet."}
        </p>
        <Link
          to={me.vaultSetUp ? "/vault" : "/vault/setup"}
          className="self-start font-medium underline underline-offset-4"
        >
          {me.vaultSetUp ? "Open your vault" : "Set up your vault"}
        </Link>
      </section>

      {me.isReviewer && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Review</h2>
          <Link to="/review" className="self-start font-medium underline underline-offset-4">
            Emergency requests
          </Link>
        </section>
      )}

      {me.vaultSetUp && (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Vault password</h2>
            <VaultPasswordForm />
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Recovery code</h2>
            <RecoveryCodeCheck due={me.recoveryCheckDue} />
          </section>
        </>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold" id="devices-heading">
          Your devices
        </h2>
        {sessions.isError && <Alert>{messageFor(sessions.error)}</Alert>}
        <ul
          aria-label="Your devices"
          className="divide-y divide-stone-200 rounded-md border border-stone-200 bg-white"
        >
          {sessions.data?.sessions.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div>
                <p className="font-medium">{s.deviceLabel}</p>
                <p className="text-sm text-stone-500">
                  Last active {dateTime.format(new Date(s.lastSeenAt))}
                </p>
              </div>
              {s.current && <span className="text-sm text-stone-600">This device</span>}
            </li>
          ))}
        </ul>
      </section>

      {leave.isError && <Alert>{messageFor(leave.error)}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => leave.mutate(false)} disabled={leave.isPending}>
          Sign out
        </Button>
        <Button variant="danger" onClick={() => leave.mutate(true)} disabled={leave.isPending}>
          Sign out of all devices
        </Button>
      </div>
    </Page>
  );
}
