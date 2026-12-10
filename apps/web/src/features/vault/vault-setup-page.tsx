import { useQueryClient } from "@tanstack/react-query";
import type { VaultSetupRequest } from "@wfi/contracts";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { messageFor } from "../../shared/api/client";
import { setUpVault } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { useVault } from "../../shared/crypto/vault-context";
import { meQueryKey, useMe } from "../../shared/hooks/use-me";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { TextField } from "../../shared/ui/text-field";

const MIN_LENGTH = 12;

/**
 * Two steps: choose a vault password, then save the recovery code. Nothing is sent to
 * the server until the person shows they saved the code.
 */
export function VaultSetupPage() {
  const me = useMe().data;
  const [created, setCreated] = useState<{ setup: VaultSetupRequest; recoveryCode: string } | null>(
    null,
  );
  if (me?.vaultSetUp && !created) return <Navigate to="/vault" replace />;
  return (
    <Page title="Set up your vault">
      {created ? <SaveRecoveryCode {...created} /> : <ChoosePassword onCreated={setCreated} />}
    </Page>
  );
}

function ChoosePassword({
  onCreated,
}: {
  onCreated: (v: { setup: VaultSetupRequest; recoveryCode: string }) => void;
}) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < MIN_LENGTH)
      return setError(`Use at least ${MIN_LENGTH} characters. A few unrelated words work well.`);
    if (password !== repeat) return setError("The two passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      onCreated(await cryptoWorker().createVault(password));
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-stone-600">
        Your vault password opens everything you lock. It never leaves this device, and we can't
        reset it for you.
      </p>
      {error && <Alert>{error}</Alert>}
      <TextField
        id="vault-password"
        label="Vault password"
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint={`At least ${MIN_LENGTH} characters.`}
      />
      <TextField
        id="vault-password-repeat"
        label="Repeat vault password"
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Button type="submit" disabled={busy}>
        {busy ? "Creating your keys…" : "Continue"}
      </Button>
    </form>
  );
}

function SaveRecoveryCode({
  setup,
  recoveryCode,
}: {
  setup: VaultSetupRequest;
  recoveryCode: string;
}) {
  const [lastGroup, setLastGroup] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const vault = useVault();

  async function finish(event: FormEvent) {
    event.preventDefault();
    if (lastGroup.trim().toUpperCase() !== recoveryCode.slice(-4)) {
      return setError("Those characters don't match the end of your recovery code.");
    }
    setBusy(true);
    try {
      await setUpVault(setup);
      await vault.adoptNewVault();
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      navigate("/vault", { replace: true });
    } catch (e) {
      setError(messageFor(e));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={finish} className="flex flex-col gap-4">
      <p className="text-stone-600">
        This recovery code opens your vault if you forget your password. Write it down or save it in
        a password manager. We show it only once and cannot see it.
      </p>
      <p
        data-testid="recovery-code"
        className="rounded-md border border-stone-300 bg-white px-4 py-3 text-center font-mono text-lg tracking-wider select-all"
      >
        {recoveryCode}
      </p>
      {error && <Alert>{error}</Alert>}
      <TextField
        id="recovery-last-group"
        label="Last 4 characters of your recovery code"
        autoComplete="off"
        maxLength={4}
        value={lastGroup}
        onChange={(e) => setLastGroup(e.target.value)}
        hint="So we know you have it."
      />
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Finish setup"}
      </Button>
    </form>
  );
}
