import {
  Buffer,
  defaultChainInfo,
  defaultChainUrl,
  timelockDecrypt,
  timelockEncrypt,
  type ChainClient,
} from "tlock-js";
import { bytes, fromBase64, toBase64, type Bytes } from "./encoding";
import { CryptoError, TooEarlyError } from "./errors";

/** drand quicknet: a public beacon every 3 seconds since genesis. */
export const QUICKNET = {
  hash: defaultChainInfo.hash,
  genesisTime: defaultChainInfo.genesis_time,
  period: defaultChainInfo.period,
};

export type Beacon = { round: number; randomness: string; signature: string };

/** Fetches a beacon. Supplied by the caller, so this package does no networking itself. */
export type FetchBeacon = (round: number) => Promise<Beacon>;

export interface TimeLock {
  readonly scheme: string;
  /** The first round released at or after the date, so nothing opens early. */
  roundAt(date: Date): number;
  timeOfRound(round: number): Date;
  lock(round: number, secret: Uint8Array): Promise<string>;
  /** Throws TooEarlyError before the round's time. */
  unlock(round: number, locked: string, now: Date): Promise<Bytes>;
}

function roundMath(genesisMs: number, periodMs: number) {
  return {
    roundAt: (date: Date) => Math.max(1, Math.ceil((date.getTime() - genesisMs) / periodMs) + 1),
    timeOfRound: (round: number) => new Date(genesisMs + (round - 1) * periodMs),
  };
}

/** Round and time arithmetic for quicknet, without any cryptography. The server uses it to check locks. */
export const quicknetRounds = roundMath(QUICKNET.genesisTime * 1000, QUICKNET.period * 1000);

export function drandQuicknet(fetchBeacon: FetchBeacon): TimeLock {
  const math = roundMath(QUICKNET.genesisTime * 1000, QUICKNET.period * 1000);
  // Chain info is fixed and public, so locking needs no network. Beacons fetched for
  // unlocking are checked against the chain's public key before use.
  const client: ChainClient = {
    options: { disableBeaconVerification: false, noCache: true },
    latest: () => Promise.reject(new Error("not used")),
    get: (round) => fetchBeacon(round),
    chain: () => ({ baseUrl: defaultChainUrl, info: async () => defaultChainInfo }),
  };

  return {
    scheme: "drand-quicknet",
    ...math,
    lock: (round, secret) => timelockEncrypt(round, Buffer.from(secret), client),
    async unlock(round, locked, now) {
      const opensAt = math.timeOfRound(round);
      if (now < opensAt) throw new TooEarlyError(opensAt);
      return bytes(await timelockDecrypt(locked, client));
    },
  };
}

/** Same round numbering, no real encryption. Only for tests and local demos. */
export function fakeTimeLock(): TimeLock {
  const math = roundMath(QUICKNET.genesisTime * 1000, QUICKNET.period * 1000);
  return {
    scheme: "fake",
    ...math,
    lock: async (round, secret) => `fake-timelock:${round}:${toBase64(secret)}`,
    async unlock(round, locked, now) {
      const opensAt = math.timeOfRound(round);
      if (now < opensAt) throw new TooEarlyError(opensAt);
      const [prefix, lockedRound, data] = locked.split(":");
      if (prefix !== "fake-timelock" || Number(lockedRound) !== round || !data)
        throw new CryptoError();
      return fromBase64(data);
    },
  };
}
