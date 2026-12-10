import { QUICKNET, type Beacon } from "@wfi/crypto";

/** Public drand relays, tried in order. Any one is enough: beacons are checked by signature. */
export const DRAND_RELAYS = [
  "https://api.drand.sh",
  "https://drand.cloudflare.com",
  "https://api2.drand.sh",
  "https://api3.drand.sh",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Fetches one beacon. A round just released may take a moment to reach the relays, so it retries briefly. */
export async function fetchBeacon(round: number): Promise<Beacon> {
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const relay of DRAND_RELAYS) {
      try {
        const res = await fetch(`${relay}/${QUICKNET.hash}/public/${round}`, {
          signal: AbortSignal.timeout(10_000),
          referrerPolicy: "no-referrer",
          credentials: "omit",
        });
        if (res.ok) return (await res.json()) as Beacon;
      } catch {
        // try the next relay
      }
    }
    await sleep(1500);
  }
  throw new Error("Could not reach the drand network. Check your connection and try again.");
}
