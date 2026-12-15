/** What the health check needs from drand: the newest round the network has published. */
export type Drand = { latestRound(): Promise<number> };

/** Public relays for the quicknet chain. Any one answering is enough. */
export const QUICKNET_CHAIN_HASH =
  "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";

export function httpDrand(
  relays: string[],
  fetchFn: typeof fetch = fetch,
  chainHash = QUICKNET_CHAIN_HASH,
): Drand {
  return {
    async latestRound() {
      let last: unknown = new Error("no relays configured");
      for (const relay of relays) {
        try {
          const res = await fetchFn(`${relay}/${chainHash}/public/latest`, {
            signal: AbortSignal.timeout(5_000),
          });
          if (!res.ok) throw new Error(`${relay} answered ${res.status}`);
          const body = (await res.json()) as { round?: unknown };
          if (typeof body.round !== "number") throw new Error(`${relay} sent no round`);
          return body.round;
        } catch (error) {
          last = error;
        }
      }
      throw last;
    },
  };
}
