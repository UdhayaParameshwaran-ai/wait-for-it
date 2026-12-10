import { useQuery } from "@tanstack/react-query";
import { fetchMe } from "../api/auth";

export const meQueryKey = ["me"] as const;

/** The signed-in user (null when signed out); undefined while loading. */
export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: ({ signal }) => fetchMe(signal) });
}
