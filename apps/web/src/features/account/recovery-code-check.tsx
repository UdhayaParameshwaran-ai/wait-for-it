import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { messageFor } from "../../shared/api/client";
import { checkRecoveryCode } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { meQueryKey } from "../../shared/hooks/use-me";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/text-field";

/** Once a year we ask: do you still have your recovery code? Typing it proves it. */
export function RecoveryCodeCheck({ due }: { due: boolean }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    setError(null);
    setBusy(true);
    try {
      const proof = await cryptoWorker().recoveryProof(code);
      if (!proof.ok) return setError(proof.message);
      await checkRecoveryCode(proof.proof);
      setCode("");
      setDone(true);
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      {due && !done && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          It's been a year. Type your recovery code to confirm you still have it.
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      {done && <p className="text-sm text-green-800">Recovery code confirmed.</p>}
      <TextField
        id="check-recovery-code"
        label="Recovery code"
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        hint="It stays on this device. We only check that it matches."
      />
      <Button
        type="submit"
        variant="secondary"
        disabled={busy || code === ""}
        className="self-start"
      >
        {busy ? "Checking…" : "Check recovery code"}
      </Button>
    </form>
  );
}
