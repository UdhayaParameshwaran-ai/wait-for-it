import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EmergencyRequestView, VaultItemDetail } from "@wfi/contracts";
import { useState, type FormEvent } from "react";
import {
  answerEmergency,
  cancelEmergency,
  fetchEmergencyOptions,
  fetchItemEmergency,
  requestEmergency,
} from "../../shared/api/emergency";
import { fetchVaultKeys } from "../../shared/api/vault";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Button } from "../../shared/ui/button";
import { TextField } from "../../shared/ui/text-field";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });
export const emergencyKey = (itemId: string) => ["vault", "emergency", itemId] as const;

/** The way to open an item before its date: a request that a person reviews, then a waiting period. */
export function EmergencySection({ item }: { item: VaultItemDetail }) {
  const current = useQuery({
    queryKey: emergencyKey(item.id),
    queryFn: () => fetchItemEmergency(item.id),
    // Answers and decisions arrive while the page is open.
    refetchInterval: 15_000,
  });
  if (!current.data) return null;
  const request = current.data.request;
  const live = request && ["submitted", "in_review", "approved"].includes(request.status);
  return (
    <section
      className="flex flex-col gap-3 border-t border-stone-200 pt-4"
      aria-label="Emergency access"
    >
      <h2 className="font-medium">Need to open this early?</h2>
      {request && <Status request={request} itemId={item.id} />}
      {!live && request?.status !== "released" && (
        <RequestForm itemId={item.id} again={request !== null} />
      )}
    </section>
  );
}

const statusText: Record<EmergencyRequestView["status"], string> = {
  submitted: "Your request is waiting for a reviewer.",
  in_review: "A reviewer is looking at your request.",
  approved: "Approved.",
  refused: "Your request was not approved. The item stays locked until its date.",
  cancelled: "You withdrew your request.",
  released: "Released: you can open this item now.",
};

function Status({ request, itemId }: { request: EmergencyRequestView; itemId: string }) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: emergencyKey(itemId) });
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cancel = useMutation({
    mutationFn: () => cancelEmergency(itemId),
    onSuccess: refresh,
    onError: (e) => setError(errorText(e)),
  });
  const answer = useMutation({
    mutationFn: () => answerEmergency(itemId, reply),
    onSuccess: () => {
      setReply("");
      return refresh();
    },
    onError: (e) => setError(errorText(e)),
  });
  const open = request.status === "submitted" || request.status === "in_review";

  return (
    <div className="flex flex-col gap-3 rounded-md border border-stone-300 bg-white p-4">
      <p className="font-medium">{statusText[request.status]}</p>
      {request.status === "approved" && request.releaseAt && (
        <p>
          It can be opened on <strong>{dateFormat.format(new Date(request.releaseAt))}</strong>.
          Until then you can still cancel. If you did not ask for this, cancel now and change your
          vault password.
        </p>
      )}
      {open && (
        <p className="text-sm text-stone-600">
          You will get an answer by {dateFormat.format(new Date(request.answerDueAt))}.
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-label="Conversation">
        {request.messages.map((m, i) => (
          <li key={i} className="text-sm">
            <span className="font-medium">{m.author === "user" ? "You" : "Reviewer"}: </span>
            {m.body}
          </li>
        ))}
      </ul>
      {error && <Alert>{error}</Alert>}
      {open && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            answer.mutate();
          }}
        >
          <TextField
            id="emergency-reply"
            label="Add to your request"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            className="self-start"
            disabled={reply.trim() === "" || answer.isPending}
          >
            Send
          </Button>
        </form>
      )}
      {(open || request.status === "approved") && (
        <Button
          variant="danger"
          className="self-start"
          disabled={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Cancel this request
        </Button>
      )}
    </div>
  );
}

function RequestForm({ itemId, again }: { itemId: string; again: boolean }) {
  const client = useQueryClient();
  const options = useQuery({ queryKey: ["emergency-options"], queryFn: fetchEmergencyOptions });
  const [shown, setShown] = useState(false);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: async () => {
      const proof = await cryptoWorker().passwordProof(await fetchVaultKeys(), password);
      return requestEmergency(itemId, { passwordProof: proof, reasonCategory: reason, message });
    },
    onSuccess: () => {
      setPassword("");
      setMessage("");
      return client.invalidateQueries({ queryKey: emergencyKey(itemId) });
    },
    onError: (e) => setError(errorText(e)),
  });

  if (!options.data) return null;
  if (!shown) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-stone-500">
          Items open on their date and not before, even for you. For a real emergency, a person
          reviews your request and answers within {options.data.answerHours} hours. If approved, it
          opens {options.data.waitHours} hours later, and you can cancel until then.
        </p>
        <Button variant="secondary" className="self-start" onClick={() => setShown(true)}>
          {again ? "Ask again" : "Ask for emergency access"}
        </Button>
      </div>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    send.mutate();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor="emergency-reason" className="text-sm font-medium">
          What kind of emergency?
        </label>
        <select
          id="emergency-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="rounded-md border border-stone-300 bg-white px-3 py-2"
        >
          <option value="">Choose a reason</option>
          {options.data.reasons.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="emergency-message" className="text-sm font-medium">
          Tell the reviewer what happened
        </label>
        <textarea
          id="emergency-message"
          rows={4}
          maxLength={options.data.maxMessageChars}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="rounded-md border border-stone-300 bg-white px-3 py-2"
        />
        <p className="text-sm text-stone-500">
          Only the reviewer sees this. It is deleted 90 days after the decision.
        </p>
      </div>
      <TextField
        id="emergency-password"
        label="Vault password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <Alert>{error}</Alert>}
      <Button
        type="submit"
        className="self-start"
        disabled={send.isPending || reason === "" || message.trim() === "" || password === ""}
      >
        {send.isPending ? "Sending…" : "Send the request"}
      </Button>
    </form>
  );
}
