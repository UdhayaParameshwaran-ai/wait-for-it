import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { LockOptions } from "@wfi/contracts";
import type { ItemKind, Payload } from "@wfi/crypto";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { messageFor } from "../../shared/api/client";
import { errorText } from "../../shared/lib/error-text";
import {
  commitItem,
  createItem,
  fetchLockOptions,
  uploadContent,
  vaultQueryKeys,
} from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { TextField } from "../../shared/ui/text-field";
import { formatSize } from "./time-left";
import { VaultGate } from "./vault-gate";

const DAY = 24 * 60 * 60 * 1000;
const longDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });

/** A datetime-local value in this browser's time zone. */
function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type Draft = {
  kind: ItemKind;
  title: string;
  password: string;
  passwordSet: boolean;
  text: string;
  file: File | null;
  unlockAt: string;
};

export function LockItemPage() {
  return (
    <VaultGate title="Lock something">
      <LockItem />
    </VaultGate>
  );
}

function LockItem() {
  const options = useQuery({ queryKey: vaultQueryKeys.options, queryFn: fetchLockOptions });
  if (options.isPending) return <Page title="Lock something">Loading…</Page>;
  if (options.isError) {
    return (
      <Page title="Lock something">
        <Alert>{messageFor(options.error)}</Alert>
      </Page>
    );
  }
  return <LockForm options={options.data} />;
}

function LockForm({ options }: { options: LockOptions }) {
  const { limits } = options;
  const [draft, setDraft] = useState<Draft>(() => ({
    kind: "password",
    title: "",
    password: "",
    passwordSet: false,
    text: "",
    file: null,
    unlockAt: toLocalInput(new Date(Date.now() + Math.max(limits.minLockDays, 1) * DAY)),
  }));
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));

  const needsPassword = draft.kind === "password" && draft.password === "";
  useEffect(() => {
    if (needsPassword)
      void cryptoWorker()
        .generatePassword()
        .then((password) => update({ password }));
  }, [needsPassword]);

  function check(): string | null {
    if (draft.title.trim() === "") return "Give it a title, so you know what it is.";
    if (draft.title.trim().length > 100) return "Keep the title to 100 characters.";
    if (draft.kind === "password" && !draft.passwordSet) {
      return "Set this password on the account first, then tick the box. Otherwise you might lock the wrong one.";
    }
    if (draft.kind === "text" && draft.text.trim() === "") return "Type the text to lock.";
    if (draft.kind === "file") {
      if (!draft.file) return "Choose a file to lock.";
      if (draft.file.size > limits.maxFileBytes)
        return `Files can be up to ${formatSize(limits.maxFileBytes)}.`;
      if (draft.file.size + limits.usedBytes > limits.quotaBytes) {
        return `That would go over your ${formatSize(limits.quotaBytes)} of storage.`;
      }
    }
    const unlockAt = new Date(draft.unlockAt);
    if (Number.isNaN(unlockAt.getTime())) return "Choose an unlock date and time.";
    const now = Date.now();
    if (unlockAt.getTime() <= now || unlockAt.getTime() < now + limits.minLockDays * DAY - 60_000) {
      return `Choose a date at least ${limits.minLockDays} day${limits.minLockDays === 1 ? "" : "s"} ahead.`;
    }
    if (unlockAt.getTime() > now + limits.maxLockDays * DAY) {
      return `Choose a date within ${Math.floor(limits.maxLockDays / 365)} years.`;
    }
    return null;
  }

  function review(event: FormEvent) {
    event.preventDefault();
    const problem = check();
    setError(problem);
    if (!problem) setReviewing(true);
  }

  if (reviewing) {
    return <Review draft={draft} options={options} onBack={() => setReviewing(false)} />;
  }

  const kinds: [ItemKind, string, string][] = [
    ["password", "Generated password", "Set it on an account you want to stay away from."],
    ["text", "Text", "A note, a letter, a code."],
    ["file", "File", `Up to ${formatSize(limits.maxFileBytes)}.`],
  ];

  return (
    <Page title="Lock something" back={{ to: "/vault", label: "Your vault" }}>
      <form onSubmit={review} className="flex flex-col gap-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">What to lock</legend>
          {kinds.map(([kind, label, hint]) => (
            <div key={kind}>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="kind"
                  checked={draft.kind === kind}
                  onChange={() => update({ kind })}
                  aria-describedby={`kind-${kind}-hint`}
                />
                {label}
              </label>
              <p id={`kind-${kind}-hint`} className="ml-6 text-sm text-stone-500">
                {hint}
              </p>
            </div>
          ))}
        </fieldset>

        {draft.kind === "password" && (
          <div className="flex flex-col gap-2">
            <p
              data-testid="generated-password"
              className="rounded-md border border-stone-300 bg-white px-4 py-3 font-mono break-all select-all"
            >
              {draft.password}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void navigator.clipboard.writeText(draft.password)}
              >
                Copy
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => update({ password: "", passwordSet: false })}
              >
                New password
              </Button>
            </div>
            <p className="text-sm text-stone-600">
              Change the account's password to this one now, and check you can sign in with it.
              Don't save it anywhere else.
            </p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={draft.passwordSet}
                onChange={(e) => update({ passwordSet: e.target.checked })}
              />
              I've set this as the account's new password
            </label>
          </div>
        )}

        {draft.kind === "text" && (
          <div className="flex flex-col gap-1">
            <label htmlFor="lock-text" className="text-sm font-medium">
              Text to lock
            </label>
            <textarea
              id="lock-text"
              rows={6}
              maxLength={100_000}
              value={draft.text}
              onChange={(e) => update({ text: e.target.value })}
              className="rounded-md border border-stone-300 bg-white px-3 py-2 focus:border-stone-900 focus:outline-none"
            />
          </div>
        )}

        {draft.kind === "file" && (
          <div className="flex flex-col gap-1">
            <label htmlFor="lock-file" className="text-sm font-medium">
              File to lock
            </label>
            <input
              id="lock-file"
              type="file"
              onChange={(e) => update({ file: e.target.files?.[0] ?? null })}
            />
            {draft.file && <p className="text-sm text-stone-500">{formatSize(draft.file.size)}</p>}
          </div>
        )}

        <TextField
          id="lock-title"
          label="Title"
          maxLength={100}
          value={draft.title}
          onChange={(e) => update({ title: e.target.value })}
          hint="Only you can read it, after unlocking your vault."
        />
        <TextField
          id="lock-date"
          label="Unlock date and time"
          type="datetime-local"
          step={1}
          value={draft.unlockAt}
          onChange={(e) => update({ unlockAt: e.target.value })}
          hint={`From ${limits.minLockDays === 1 ? "1 day" : `${limits.minLockDays} days`} to ${Math.floor(limits.maxLockDays / 365)} years ahead.`}
        />
        <Button type="submit">Review</Button>
      </form>
    </Page>
  );
}

async function payloadOf(draft: Draft): Promise<Payload> {
  const text = (value: string, name: string) => ({
    name,
    type: "text/plain;charset=utf-8",
    data: new TextEncoder().encode(value),
  });
  if (draft.kind === "password") return text(draft.password, "password.txt");
  if (draft.kind === "text") return text(draft.text, "text.txt");
  const file = draft.file!;
  return {
    name: file.name,
    type: file.type || "application/octet-stream",
    data: new Uint8Array(await file.arrayBuffer()),
  };
}

function Review({
  draft,
  options,
  onBack,
}: {
  draft: Draft;
  options: LockOptions;
  onBack: () => void;
}) {
  const [understood, setUnderstood] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const unlockAt = new Date(draft.unlockAt);
  const opens = longDate.format(unlockAt);

  async function lock() {
    setError(null);
    try {
      setStage("Encrypting…");
      const payload = await payloadOf(draft);
      const worker = cryptoWorker();
      const created = await createItem(await worker.encryptedSize(payload));
      const { commit, content } = await worker.lock({
        itemId: created.id,
        payload,
        meta: { title: draft.title.trim(), kind: draft.kind },
        unlockAt,
        escrow: options.escrow,
      });
      setStage("Uploading…");
      await uploadContent(created.uploadUrl, content);
      setStage("Locking…");
      await commitItem(created.id, commit);
      await queryClient.invalidateQueries({ queryKey: ["vault"] });
      navigate(`/vault/items/${created.id}`, { replace: true });
    } catch (e) {
      setError(errorText(e));
      setStage(null);
    }
  }

  return (
    <Page title="Lock something">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-stone-500">Title</dt>
        <dd className="font-medium">{draft.title.trim()}</dd>
        <dt className="text-stone-500">Opens</dt>
        <dd className="font-medium">{opens}</dd>
      </dl>
      <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">You can't open, change or replace it before {opens}.</p>
        <p className="mt-1">
          You will need your vault password or recovery code to open it then. If you lose both,
          nobody can open it.
        </p>
      </div>
      {error && <Alert>{error}</Alert>}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={understood}
          onChange={(e) => setUnderstood(e.target.checked)}
        />
        I understand
      </label>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={onBack} disabled={stage !== null}>
          Back
        </Button>
        <Button onClick={() => void lock()} disabled={!understood || stage !== null}>
          {stage ?? "Lock it"}
        </Button>
      </div>
    </Page>
  );
}
