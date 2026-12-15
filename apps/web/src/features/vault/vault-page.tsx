import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchItems, vaultQueryKeys } from "../../shared/api/vault";
import { useVault } from "../../shared/crypto/vault-context";
import { useNow } from "../../shared/hooks/use-now";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { timeLeft } from "./time-left";
import { kindLabel, useItemMetas } from "./use-item-metas";
import { VaultGate } from "./vault-gate";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function VaultPage() {
  return (
    <VaultGate title="Your vault">
      <UnlockedVault />
    </VaultGate>
  );
}

function UnlockedVault() {
  const vault = useVault();
  const items = useQuery({ queryKey: vaultQueryKeys.items, queryFn: fetchItems });
  const metas = useItemMetas(items.data?.items);
  const now = useNow(30_000);

  return (
    <Page title="Your vault">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-stone-600">
          Your vault is unlocked on this device. It locks itself after 15 minutes without activity.
        </p>
        <Button variant="secondary" onClick={() => void vault.lock()}>
          Lock now
        </Button>
      </div>
      <Link
        to="/vault/new"
        className="self-start rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
      >
        Lock something
      </Link>

      {items.isPending && <p className="text-stone-500">Loading…</p>}
      {items.data?.items.length === 0 && <p className="text-stone-600">Nothing locked yet.</p>}
      <ul className="flex flex-col divide-y divide-stone-200" aria-label="Your items">
        {items.data?.items.map((item) => {
          const meta = metas.data?.[item.id];
          const unlockAt = new Date(item.unlockAt);
          const left = timeLeft(now, unlockAt);
          return (
            <li key={item.id}>
              <Link
                to={`/vault/items/${item.id}`}
                className="flex flex-col gap-0.5 py-3 hover:bg-stone-50"
              >
                <span className="font-medium">
                  {meta ? meta.title : meta === null ? "Unreadable item" : "…"}
                </span>
                <span className="text-sm text-stone-600">
                  {meta ? `${kindLabel[meta.kind]} · ` : ""}
                  {item.deletion
                    ? `Closed, deleted on ${dateFormat.format(new Date(item.deletion.executeAt))}`
                    : left
                      ? `Opens ${dateFormat.format(unlockAt)} (in ${left})`
                      : "Ready to open"}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}
