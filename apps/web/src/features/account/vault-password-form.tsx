import { useState, type FormEvent } from "react";
import { messageFor } from "../../shared/api/client";
import { changeVaultPassword, fetchVaultKeys } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { checkNewPassword } from "../../shared/lib/vault-password";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/text-field";

/** Changes the password that opens the vault. Your items and your recovery code stay as they are. */
export function VaultPasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    const problem = checkNewPassword(next, repeat);
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    try {
      const keys = await fetchVaultKeys();
      const result = await cryptoWorker().changePassword(keys, current, next);
      if (!result.ok) return setError(result.message);
      await changeVaultPassword({ ...result.body, keyVersion: keys.keyVersion });
      setCurrent("");
      setNext("");
      setRepeat("");
      setDone(true);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      {error && <Alert>{error}</Alert>}
      {done && <p className="text-sm text-green-800">Your vault password was changed.</p>}
      <TextField
        id="current-vault-password"
        label="Current vault password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        id="new-vault-password"
        label="New vault password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <TextField
        id="repeat-new-vault-password"
        label="Repeat new vault password"
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Button type="submit" disabled={busy || current === ""} className="self-start">
        {busy ? "Changing…" : "Change vault password"}
      </Button>
    </form>
  );
}
