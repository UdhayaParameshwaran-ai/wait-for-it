import { useQuery } from "@tanstack/react-query";
import type { VaultItemDetail } from "@wfi/contracts";
import type { ItemMeta, Payload } from "@wfi/crypto";
import { useState } from "react";
import { useParams } from "react-router";
import { messageFor } from "../../shared/api/client";
import { errorText } from "../../shared/lib/error-text";
import { fetchItemEmergency, fetchReleasedTimeShare } from "../../shared/api/emergency";
import { fetchContent, fetchItem, fetchVaultKeys, vaultQueryKeys } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { useNow } from "../../shared/hooks/use-now";
import { saveFile } from "../../shared/lib/save-file";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { formatSize, timeLeft } from "./time-left";
import { kindLabel, useItemMetas } from "./use-item-metas";
import { DeleteItem } from "./delete-item";
import { EmergencySection, emergencyKey } from "./emergency-section";
import { VaultGate } from "./vault-gate";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "medium" });
const back = { to: "/vault", label: "Your vault" };

export function ItemPage() {
  return (
    <VaultGate title="Your item">
      <Item />
    </VaultGate>
  );
}

function Item() {
  const { id = "" } = useParams();
  const item = useQuery({ queryKey: vaultQueryKeys.item(id), queryFn: () => fetchItem(id) });
  const metas = useItemMetas(item.data ? [item.data] : undefined);

  if (item.isPending || metas.isPending)
    return (
      <Page title="Your item" back={back}>
        Loading…
      </Page>
    );
  if (item.isError) {
    return (
      <Page title="Your item" back={back}>
        <Alert>{messageFor(item.error)}</Alert>
      </Page>
    );
  }
  return <ItemView item={item.data} meta={metas.data?.[item.data.id] ?? null} />;
}

function ItemView({ item, meta }: { item: VaultItemDetail; meta: ItemMeta | null }) {
  const now = useNow(1000);
  const unlockAt = new Date(item.unlockAt);
  const left = timeLeft(now, unlockAt);
  const title = meta?.title ?? "Unreadable item";
  const [busy, setBusy] = useState<"export" | "open" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Payload | null>(null);
  // After an approved emergency, the item opens before its date with the time share we hand over.
  const emergency = useQuery({
    queryKey: emergencyKey(item.id),
    queryFn: () => fetchItemEmergency(item.id),
  });
  const released = left !== null && emergency.data?.request?.status === "released";

  async function downloadCopy() {
    setBusy("export");
    setError(null);
    try {
      const [keys, content] = await Promise.all([fetchVaultKeys(), fetchContent(item.id)]);
      const json = await cryptoWorker().buildExport(item, keys, content);
      saveFile(new Blob([json], { type: "application/json" }), `wait-for-it-${item.id}.json`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function open() {
    setBusy("open");
    setError(null);
    try {
      const timeShare =
        released || item.timeShare.released
          ? (await fetchReleasedTimeShare(item.id)).timeShare
          : undefined;
      setOpened(await cryptoWorker().open(item, await fetchContent(item.id), timeShare));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page title={title} back={back}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {meta && (
          <>
            <dt className="text-stone-500">Kind</dt>
            <dd>{kindLabel[meta.kind]}</dd>
          </>
        )}
        <dt className="text-stone-500">Locked</dt>
        <dd>{dateFormat.format(new Date(item.lockedAt))}</dd>
        <dt className="text-stone-500">Opens</dt>
        <dd>{dateFormat.format(unlockAt)}</dd>
        <dt className="text-stone-500">Size</dt>
        <dd>{formatSize(item.sizeBytes)} encrypted</dd>
      </dl>

      {error && <Alert>{error}</Alert>}

      {item.deletion ? null : opened ? (
        <Opened payload={opened} meta={meta} />
      ) : left && !released ? (
        <p className="text-lg font-medium" aria-live="off">
          Opens in {left}
        </p>
      ) : (
        <Button onClick={() => void open()} disabled={busy !== null}>
          {busy === "open" ? "Opening…" : "Open"}
        </Button>
      )}

      {!item.deletion && (
        <div className="flex flex-col gap-1 border-t border-stone-200 pt-4">
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => void downloadCopy()}
            disabled={busy !== null}
          >
            {busy === "export" ? "Preparing…" : "Download encrypted copy"}
          </Button>
          <p className="text-sm text-stone-500">
            A file you can keep anywhere. It opens on the same date with your vault password or
            recovery code, even without Wait For It, using the open-source opener.
          </p>
        </div>
      )}

      {!item.deletion && left !== null && !opened && <EmergencySection item={item} />}

      <DeleteItem item={item} />
    </Page>
  );
}

function Opened({ payload, meta }: { payload: Payload; meta: ItemMeta | null }) {
  if (meta?.kind === "file") {
    return (
      <Button
        className="self-start"
        onClick={() =>
          saveFile(new Blob([payload.data as BlobPart], { type: payload.type }), payload.name)
        }
      >
        Save {payload.name}
      </Button>
    );
  }
  const text = new TextDecoder().decode(payload.data);
  return (
    <div className="flex flex-col gap-2">
      <pre className="rounded-md border border-stone-300 bg-white p-4 font-mono text-sm break-all whitespace-pre-wrap select-all">
        {text}
      </pre>
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => void navigator.clipboard.writeText(text)}
      >
        Copy
      </Button>
    </div>
  );
}
