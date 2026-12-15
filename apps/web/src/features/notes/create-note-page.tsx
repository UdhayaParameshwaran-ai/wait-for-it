import type { NoteOptions } from "@wfi/contracts";
import { MAX_NAME_CHARS, MAX_NOTE_CHARS } from "@wfi/crypto";
import { useMutation, useQuery } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { useState, type FormEvent } from "react";
import { createNote, fetchNoteOptions } from "../../shared/api/notes";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { CopyField } from "../../shared/ui/copy-field";
import { Page } from "../../shared/ui/page";
import { TextField } from "../../shared/ui/text-field";
import { deleteLink, noteLink, whatsappUrl } from "./links";

const DAY = 24 * 60 * 60 * 1000;

/** A datetime-local value in this browser's time zone. */
const toLocalInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

type Result = { shareLink: string; deleteLink: string; to: string };

/** No account needed: lock a message for someone and share the link. */
export function CreateNotePage() {
  const options = useQuery({ queryKey: ["note-options"], queryFn: fetchNoteOptions });
  const [result, setResult] = useState<Result | null>(null);
  if (result) return <Done result={result} />;

  return (
    <Page title="Lock a note for someone">
      {options.isError && <Alert>{errorText(options.error)}</Alert>}
      {options.data && <NoteForm options={options.data} onDone={setResult} />}
    </Page>
  );
}

function NoteForm({ options, onDone }: { options: NoteOptions; onDone: (r: Result) => void }) {
  const { limits, escrow } = options;
  const [message, setMessage] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [revealAt, setRevealAt] = useState(() =>
    toLocalInput(new Date(Date.now() + Math.max(limits.minLockDays, 1) * DAY)),
  );
  const [error, setError] = useState<string | null>(null);

  const lock = useMutation({
    mutationFn: async () => {
      const unlockAt = new Date(revealAt);
      if (message.trim() === "") throw new Error("Write a message first.");
      if (Number.isNaN(unlockAt.getTime())) throw new Error("Choose a reveal date and time.");
      const now = Date.now();
      if (
        unlockAt.getTime() <= now ||
        unlockAt.getTime() < now + limits.minLockDays * DAY - 60_000
      ) {
        throw new Error(
          limits.minLockDays > 0
            ? `Choose a date at least ${limits.minLockDays} day(s) ahead.`
            : "Choose a date in the future.",
        );
      }
      if (unlockAt.getTime() > now + limits.maxLockDays * DAY) {
        throw new Error(`Choose a date at most ${limits.maxLockDays} days ahead.`);
      }
      const noteId = crypto.randomUUID();
      const locked = await cryptoWorker().lockNote({
        noteId,
        note: { message, from: from.trim(), to: to.trim() },
        unlockAt,
        escrow,
      });
      await createNote(locked.body);
      return {
        shareLink: noteLink(window.location.origin, noteId, locked.key),
        deleteLink: deleteLink(window.location.origin, noteId, locked.deleteToken),
        to: to.trim(),
      };
    },
    onSuccess: onDone,
    onError: (e) => setError(errorText(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    lock.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <p className="text-stone-600">
        Write something now. It stays locked until the time you choose, even from us, and then opens
        for anyone who has the link.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor="message" className="text-sm font-medium">
          Message
        </label>
        <textarea
          id="message"
          rows={6}
          maxLength={MAX_NOTE_CHARS}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="rounded-md border border-stone-300 bg-white px-3 py-2 focus:border-stone-900 focus:outline-none"
        />
      </div>
      <TextField
        id="from"
        label="From (optional)"
        maxLength={MAX_NAME_CHARS}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <TextField
        id="to"
        label="To (optional)"
        maxLength={MAX_NAME_CHARS}
        value={to}
        onChange={(e) => setTo(e.target.value)}
      />
      <TextField
        id="reveal"
        label="Reveal date and time"
        type="datetime-local"
        step={1}
        value={revealAt}
        onChange={(e) => setRevealAt(e.target.value)}
        hint="It cannot be changed or opened early. Once it opens, it disappears a day later."
      />
      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={lock.isPending}>
        {lock.isPending ? "Locking…" : "Lock the note"}
      </Button>
    </form>
  );
}

function Done({ result }: { result: Result }) {
  const intro = result.to
    ? `A note for ${result.to}, it opens when the time comes:`
    : "A note that opens when the time comes:";
  return (
    <Page title="Your note is locked">
      <p className="text-stone-600">
        Share the first link with the person it is for. Keep the private delete link to yourself: it
        is the only way to change your mind, and we cannot recover it.
      </p>
      <CopyField id="share-link" label="Link to share" value={result.shareLink} />
      <div className="flex items-center gap-4">
        <div className="rounded-md border border-stone-200 bg-white p-3">
          <QRCodeSVG
            value={result.shareLink}
            size={128}
            role="img"
            aria-label="QR code for the note link"
          />
        </div>
        <a
          href={whatsappUrl(intro, result.shareLink)}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium hover:bg-stone-100"
        >
          Share on WhatsApp
        </a>
      </div>
      <CopyField
        id="delete-link"
        label="Private delete link"
        value={result.deleteLink}
        hint="Deleting waits 7 days first, and you can cancel during that time."
      />
    </Page>
  );
}
