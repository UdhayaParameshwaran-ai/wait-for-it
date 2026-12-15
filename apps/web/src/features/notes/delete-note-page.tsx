import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams } from "react-router";
import { cancelNoteDeletion, manageNote, startNoteDeletion } from "../../shared/api/notes";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { tokenFromHash } from "./links";

/** The sender's private page. The delete token in the link proves it is them. */
export function DeleteNotePage() {
  const { id = "" } = useParams();
  const token = tokenFromHash(useLocation().hash);
  const client = useQueryClient();
  // The token is part of the key: a different token must never show what an earlier one loaded.
  const key = ["note-manage", id, token];

  const state = useQuery({
    queryKey: key,
    queryFn: () => manageNote(id, token!),
    enabled: token !== null,
    retry: false,
  });
  const start = useMutation({
    mutationFn: () => startNoteDeletion(id, token!),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const cancel = useMutation({
    mutationFn: () => cancelNoteDeletion(id, token!),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });

  if (token === null) {
    return (
      <Page title="This link is incomplete">
        <p className="text-stone-600">
          The private delete link needs everything after the #. Use the full link you were given.
        </p>
      </Page>
    );
  }
  if (state.isError) {
    return (
      <Page title="Delete this note">
        <Alert>{errorText(state.error)}</Alert>
      </Page>
    );
  }
  if (!state.data) return <Page title="One moment…">{null}</Page>;

  const { deletion, unlockAt, openedAt } = state.data;
  const failure = start.error ?? cancel.error;
  return (
    <Page title="Delete this note">
      <p className="text-stone-600">
        {openedAt
          ? "It has been opened, so it will disappear by itself a day after that first time."
          : `It stays locked until ${new Date(unlockAt).toLocaleString()}.`}
      </p>
      {failure && <Alert>{errorText(failure)}</Alert>}
      {deletion ? (
        <>
          <p>
            It will be deleted on <strong>{new Date(deletion.executeAt).toLocaleString()}</strong>.
            Until then nobody can open it, and you can still change your mind.
          </p>
          <Button variant="secondary" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
            Cancel deletion
          </Button>
        </>
      ) : (
        <>
          <p className="text-stone-600">
            Deleting waits 7 days first, so a mistake can be undone. During the wait nobody can open
            the note.
          </p>
          <Button variant="danger" onClick={() => start.mutate()} disabled={start.isPending}>
            Start deletion
          </Button>
        </>
      )}
    </Page>
  );
}
