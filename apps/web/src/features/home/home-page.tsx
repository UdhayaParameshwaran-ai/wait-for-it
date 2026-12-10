import { healthSchema } from "@wfi/contracts";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../../shared/api/client";

/** Placeholder until the real home page; shows that web and API are connected. */
export function HomePage() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => apiRequest("/health/ready", { schema: healthSchema, signal }),
  });

  const status = health.isPending ? "checking…" : health.isSuccess ? "connected" : "not reachable";

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="text-3xl font-semibold tracking-tight">Wait For It</h1>
      <p className="text-stone-600">Lock things away until the time is right.</p>
      <p className="text-sm text-stone-500" role="status">
        Service: {status}
      </p>
    </main>
  );
}
