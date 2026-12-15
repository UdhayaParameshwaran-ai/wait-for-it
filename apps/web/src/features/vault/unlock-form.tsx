import { useState, type FormEvent } from "react";
import { messageFor } from "../../shared/api/client";
import { fetchVaultKeys, resetVaultPassword } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { useVault } from "../../shared/crypto/vault-context";
import { checkNewPassword } from "../../shared/lib/vault-password";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/text-field";

export function UnlockForm() {
  const vault = useVault();
  const [useCode, setUseCode] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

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

  if (forgot) return <ResetForm onCancel={() => setForgot(false)} />;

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
      <button
        type="button"
        className="self-start text-sm text-stone-600 underline underline-offset-4"
        onClick={() => setForgot(true)}
      >
        Forgot your vault password?
      </button>
    </form>
  );
}

/** Forgot the vault password: the recovery code sets a new one, then opens the vault. */
function ResetForm({ onCancel }: { onCancel: () => void }) {
  const vault = useVault();
  const [code, setCode] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = checkNewPassword(next, repeat);
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    try {
      const keys = await fetchVaultKeys();
      const result = await cryptoWorker().resetPassword(keys, code, next);
      if (!result.ok) return setError(result.message);
      await resetVaultPassword({ ...result.body, keyVersion: keys.keyVersion });
      const failure = await vault.unlock({ recoveryCode: code });
      if (failure) setError(failure);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <p className="text-stone-600">
        Type your recovery code and choose a new vault password. Your items stay as they are.
      </p>
      {error && <Alert>{error}</Alert>}
      <TextField
        id="reset-code"
        label="Recovery code"
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <TextField
        id="reset-password"
        label="New vault password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <TextField
        id="reset-password-repeat"
        label="Repeat new vault password"
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Button type="submit" disabled={busy || code === ""}>
        {busy ? "Resetting…" : "Reset password"}
      </Button>
      <button
        type="button"
        className="self-start text-sm text-stone-600 underline underline-offset-4"
        onClick={onCancel}
      >
        Back to unlock
      </button>
    </form>
  );
}
