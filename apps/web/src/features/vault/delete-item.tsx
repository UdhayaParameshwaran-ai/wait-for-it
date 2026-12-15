import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { VaultItemDetail } from "@wfi/contracts";
import { useState, type FormEvent } from "react";
import {
  cancelItemDeletion,
  fetchVaultKeys,
  startItemDeletion,
  vaultQueryKeys,
} from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/text-field";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

/** Deleting waits 7 days and needs the vault password again. Until the wait ends it can be cancelled. */
export function DeleteItem({ item }: { item: VaultItemDetail }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: vaultQueryKeys.items });
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const start = useMutation({
    mutationFn: async () => {
      const proof = await cryptoWorker().passwordProof(await fetchVaultKeys(), password);
      return startItemDeletion(item.id, proof);
    },
    onSuccess: () => {
      setPassword("");
      return refresh();
    },
    onError: (e) => setError(errorText(e)),
  });
  const cancel = useMutation({
    mutationFn: () => cancelItemDeletion(item.id),
    onSuccess: refresh,
    onError: (e) => setError(errorText(e)),
  });

  if (item.deletion) {
    return (
      <div className="flex flex-col gap-2 rounded-md border border-red-200 bg-red-50 p-4">
        <p>
          This item will be deleted on{" "}
          <strong>{dateFormat.format(new Date(item.deletion.executeAt))}</strong>. Until then it is
          closed: it cannot be opened or downloaded. You can still change your mind.
        </p>
        {error && <Alert>{error}</Alert>}
        <Button
          variant="secondary"
          className="self-start"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Cancel deletion
        </Button>
      </div>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    start.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-stone-200 pt-4">
      <h2 className="font-medium">Delete this item</h2>
      <p className="text-sm text-stone-500">
        It is deleted for good after 7 days. During that time it is closed, and you can cancel.
      </p>
      <TextField
        id="delete-password"
        label="Vault password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <Alert>{error}</Alert>}
      <Button
        type="submit"
        variant="danger"
        className="self-start"
        disabled={start.isPending || password === ""}
      >
        {start.isPending ? "Checking…" : "Start deletion"}
      </Button>
    </form>
  );
}
