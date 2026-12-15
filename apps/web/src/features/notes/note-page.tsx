import type { NoteView } from "@wfi/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router";
import { ApiError } from "../../shared/api/client";
import { fetchNote } from "../../shared/api/notes";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Page } from "../../shared/ui/page";
import { formatCountdown } from "./countdown";
import { keyFromHash } from "./links";

/** What the recipient sees. No account: the link holds the id, and the key after the # opens it. */
export function NotePage() {
  const { id = "" } = useParams();
  const { hash } = useLocation();
  const key = keyFromHash(hash);

  const note = useQuery({
    queryKey: ["note", id],
    queryFn: ({ signal }) => fetchNote(id, signal),
    enabled: key !== null,
    retry: false,
    // While it counts down, check again now and then, so a note the sender deleted or cancelled shows up.
    refetchInterval: (query) => (query.state.data?.state === "open" ? false : 30_000),
  });

  if (key === null) {
    return (
      <Page title="This link is incomplete">
        <p className="text-stone-600">
          The part of the link after the # is missing, and without it nobody can open the note, not
          even us. Ask the sender for the full link.
        </p>
      </Page>
    );
  }
  if (note.isError) {
    const gone = note.error instanceof ApiError && note.error.status === 404;
    return (
      <Page title={gone ? "This note is gone" : "Something went wrong"}>
        {gone ? (
          <p className="text-stone-600">
            Notes disappear a day after they are first opened, or if the sender deleted them.
          </p>
        ) : (
          <Alert>{errorText(note.error)}</Alert>
        )}
      </Page>
    );
  }
  if (!note.data) return <Page title="One moment…">{null}</Page>;

  const view = note.data;
  if (view.state === "closed") {
    return (
      <Page title="This note isn't available">
        <p className="text-stone-600">
          The sender has asked for it to be deleted. It may come back if they change their mind.
        </p>
      </Page>
    );
  }
  if (view.state === "locked") {
    return <Waiting unlockAt={new Date(view.unlockAt)} onReady={() => void note.refetch()} />;
  }
  return <Opened id={id} secret={key} view={view} />;
}

/** The countdown. When it reaches zero the page asks the server again, with no reload. */
function Waiting({ unlockAt, onReady }: { unlockAt: Date; onReady: () => void }) {
  const [left, setLeft] = useState(() => unlockAt.getTime() - Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = unlockAt.getTime() - Date.now();
      setLeft(remaining);
      // The server decides when it is time, so ask a little after the clock says so, then keep asking.
      if (remaining <= 0) onReady();
    }, 1000);
    return () => clearInterval(timer);
  }, [unlockAt, onReady]);

  return (
    <Page title="A note is waiting for you">
      <p className="text-lg">{left > 0 ? `Opens in ${formatCountdown(left)}` : "Opening…"}</p>
      <p className="text-stone-600">
        It opens on {unlockAt.toLocaleString()}. Keep this page open, or come back with the same
        link.
      </p>
    </Page>
  );
}

type OpenView = Extract<NoteView, { state: "open" }>;

function Opened({ id, secret, view }: { id: string; secret: string; view: OpenView }) {
  // The beacon can be a second or two behind our clock at the very moment of the reveal, so try again.
  const opened = useQuery({
    queryKey: ["note-content", id, secret, view.openedAt],
    queryFn: () => cryptoWorker().openNote(id, secret, view),
    retry: 8,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    staleTime: Infinity,
  });

  if (opened.isError) {
    return (
      <Page title="This note could not be opened">
        <Alert>{errorText(opened.error)}</Alert>
        <p className="text-stone-600">Check that you have the whole link, then reload the page.</p>
      </Page>
    );
  }
  if (!opened.data) return <Page title="Opening…">{null}</Page>;

  const { message, from, to } = opened.data;
  return (
    <Page title={to ? `A note for ${to}` : "A note for you"}>
      {from && <p className="text-stone-600">From {from}</p>}
      <p className="whitespace-pre-wrap rounded-md border border-stone-200 bg-white p-4 text-lg">
        {message}
      </p>
      <p className="text-sm text-stone-500">
        This note will disappear on {new Date(view.expiresAt).toLocaleString()}. Copy anything you
        want to keep.
      </p>
    </Page>
  );
}
