import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { fetchReviewQueue } from "../../shared/api/emergency";
import { errorText } from "../../shared/lib/error-text";
import { Alert } from "../../shared/ui/alert";
import { Page } from "../../shared/ui/page";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The reviewer's queue: oldest first, with what is overdue marked. */
export function ReviewPage() {
  const queue = useQuery({
    queryKey: ["review", "queue"],
    queryFn: fetchReviewQueue,
    refetchInterval: 30_000,
  });
  return (
    <Page title="Emergency requests" back={{ to: "/account", label: "Your account" }}>
      {queue.isError && <Alert>{errorText(queue.error)}</Alert>}
      {queue.data?.requests.length === 0 && <p className="text-stone-600">Nothing is waiting.</p>}
      <ul className="flex flex-col divide-y divide-stone-200" aria-label="Requests">
        {queue.data?.requests.map((r) => (
          <li key={r.id}>
            <Link to={`/review/${r.id}`} className="flex flex-col gap-0.5 py-3 hover:bg-stone-50">
              <span className="font-medium">
                {r.reasonCategory} · {r.status === "in_review" ? "in review" : "new"}
                {r.overdue && <strong className="ml-2 text-red-700">Overdue</strong>}
              </span>
              <span className="text-sm text-stone-600">
                Asked {dateFormat.format(new Date(r.createdAt))} · answer due{" "}
                {dateFormat.format(new Date(r.answerDueAt))}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}
