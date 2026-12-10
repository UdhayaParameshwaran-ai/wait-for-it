import { useQuery } from "@tanstack/react-query";
import type { ItemMeta } from "@wfi/crypto";
import { cryptoWorker } from "../../shared/crypto/crypto-worker";

/** Decrypts titles and kinds in the worker. Kept in memory only while the page is open. */
export function useItemMetas(items: { id: string; encryptedMeta: string }[] | undefined) {
  return useQuery({
    queryKey: ["vault", "metas", items?.map((i) => i.id).join(",")],
    queryFn: (): Promise<Record<string, ItemMeta | null>> => cryptoWorker().readMetas(items ?? []),
    enabled: items !== undefined,
    gcTime: 0,
  });
}

export const kindLabel = { password: "Password", text: "Text", file: "File" } as const;
