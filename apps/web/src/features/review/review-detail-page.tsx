import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { askAsReviewer, decideAsReviewer, fetchReviewDetail } from "../../shared/api/emergency";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { Page } from "../../shared/ui/page";
import { TextField } from "../../shared/ui/text-field";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });
const back = { to: "/review", label: "All requests" };

/** One request: the conversation and the dates. The reviewer never sees the item, its title or its owner. */
export function ReviewDetailPage() {
  const { id = "" } = useParams();
  const client = useQueryClient();
  const navigate = useNavigate();
  const key = ["review", "request", id];
  const detail = useQuery({ queryKey: key, queryFn: () => fetchReviewDetail(id) });
  const [question, setQuestion] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const ask = useMutation({
    mutationFn: () => askAsReviewer(id, question),
    onSuccess: () => {
      setQuestion("");
      return client.invalidateQueries({ queryKey: key });
    },
    onError: (e) => setError(errorText(e)),
  });
  const decide = useMutation({
    mutationFn: (decision: "approve" | "refuse") => decideAsReviewer(id, decision, note.trim()),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["review"] });
      navigate("/review");
    },
    onError: (e) => setError(errorText(e)),
  });

  if (detail.isError) {
    return (
      <Page title="Emergency request" back={back}>
        <Alert>{errorText(detail.error)}</Alert>
      </Page>
    );
  }
  if (!detail.data)
    return (
      <Page title="Emergency request" back={back}>
        Loading…
      </Page>
    );
  const r = detail.data;
  const open = r.status === "submitted" || r.status === "in_review";

  return (
    <Page title="Emergency request" back={back}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-stone-500">Reason</dt>
        <dd>{r.reasonCategory}</dd>
        <dt className="text-stone-500">Asked</dt>
        <dd>{dateFormat.format(new Date(r.createdAt))}</dd>
        <dt className="text-stone-500">Answer due</dt>
        <dd>{dateFormat.format(new Date(r.answerDueAt))}</dd>
        <dt className="text-stone-500">Item locked</dt>
        <dd>{dateFormat.format(new Date(r.itemLockedAt))}</dd>
        <dt className="text-stone-500">Item opens</dt>
        <dd>{dateFormat.format(new Date(r.itemUnlockAt))}</dd>
        <dt className="text-stone-500">Status</dt>
        <dd>{r.status}</dd>
      </dl>
      <ul className="flex flex-col gap-2" aria-label="Conversation">
        {r.messages.map((m, i) => (
          <li key={i} className="rounded-md border border-stone-200 bg-white p-3 text-sm">
            <span className="font-medium">{m.author === "user" ? "Requester" : "Reviewer"}: </span>
            {m.body}
          </li>
        ))}
      </ul>
      {error && <Alert>{error}</Alert>}
      {open ? (
        <>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              ask.mutate();
            }}
          >
            <TextField
              id="question"
              label="Ask a question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <Button
              type="submit"
              variant="secondary"
              className="self-start"
              disabled={question.trim() === "" || ask.isPending}
            >
              Send question
            </Button>
          </form>
          <TextField
            id="note"
            label="Note for the record (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex gap-3">
            <Button disabled={decide.isPending} onClick={() => decide.mutate("approve")}>
              Approve
            </Button>
            <Button
              variant="danger"
              disabled={decide.isPending}
              onClick={() => decide.mutate("refuse")}
            >
              Refuse
            </Button>
          </div>
          <p className="text-sm text-stone-500">
            Approving starts the waiting period. The owner is told and can cancel until it ends.
          </p>
        </>
      ) : (
        <p className="text-stone-600">This request is finished.</p>
      )}
    </Page>
  );
}
