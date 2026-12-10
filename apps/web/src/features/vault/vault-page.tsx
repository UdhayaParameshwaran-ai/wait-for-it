import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { messageFor } from "../../shared/api/client";
import { useVault } from "../../shared/crypto/vault-context";
import { useMe } from "../../shared/hooks/use-me";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { TextField } from "../../shared/ui/text-field";

export function VaultPage() {
  const me = useMe().data;
  const vault = useVault();

  if (!me?.vaultSetUp) {
    return (
      <Page title="Your vault">
        <p className="text-stone-600">You haven't set up your vault yet.</p>
        <Link to="/vault/setup" className="font-medium underline underline-offset-4">
          Set up your vault
        </Link>
      </Page>
    );
  }

  return (
    <Page title="Your vault">
      {vault.unlocked ? (
        <>
          <p className="text-stone-600">
            Your vault is unlocked on this device. It locks itself after 15 minutes without
            activity.
          </p>
          <Button variant="secondary" onClick={() => void vault.lock()}>
            Lock now
          </Button>
        </>
      ) : (
        <UnlockForm />
      )}
    </Page>
  );
}

function UnlockForm() {
  const vault = useVault();
  const [useCode, setUseCode] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const failure = await vault.unlock(useCode ? { recoveryCode: value } : { password: value });
      if (failure) setError(failure);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-stone-600">Your vault is locked.</p>
      {error && <Alert>{error}</Alert>}
      {useCode ? (
        <TextField
          id="unlock-code"
          label="Recovery code"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      ) : (
        <TextField
          id="unlock-password"
          label="Vault password"
          type="password"
          autoComplete="current-password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      )}
      <Button type="submit" disabled={busy || value === ""}>
        {busy ? "Unlocking…" : "Unlock"}
      </Button>
      <button
        type="button"
        className="self-start text-sm text-stone-600 underline underline-offset-4"
        onClick={() => {
          setUseCode(!useCode);
          setValue("");
          setError(null);
        }}
      >
        {useCode ? "Use the vault password instead" : "Use the recovery code instead"}
      </button>
    </form>
  );
}
