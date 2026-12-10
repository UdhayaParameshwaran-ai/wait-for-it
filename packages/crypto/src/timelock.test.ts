import { describe, expect, it } from "vitest";
import { randomBytes, toHex } from "./encoding";
import { TooEarlyError } from "./errors";
import { drandQuicknet, fakeTimeLock, QUICKNET } from "./timelock";

const GENESIS = QUICKNET.genesisTime * 1000;
const noNetwork = async () => {
  throw new Error("network used");
};

describe("quicknet rounds", () => {
  it("numbers rounds every 3 seconds from genesis", () => {
    const tl = drandQuicknet(noNetwork);
    expect(tl.roundAt(new Date(GENESIS))).toBe(1);
    expect(tl.timeOfRound(1).getTime()).toBe(GENESIS);
    expect(tl.timeOfRound(101).getTime()).toBe(GENESIS + 300_000);
  });

  it("never picks a round released before the unlock date", () => {
    const tl = drandQuicknet(noNetwork);
    for (const offset of [1, 1_000, 2_999, 3_000, 3_001, 86_400_000 + 7]) {
      const unlockAt = new Date(GENESIS + offset);
      const round = tl.roundAt(unlockAt);
      expect(tl.timeOfRound(round).getTime()).toBeGreaterThanOrEqual(unlockAt.getTime());
      expect(tl.timeOfRound(round).getTime() - unlockAt.getTime()).toBeLessThan(3_000);
    }
  });
});

describe("drand quicknet time-lock", () => {
  it("locks without any network access", async () => {
    const tl = drandQuicknet(noNetwork);
    const locked = await tl.lock(tl.roundAt(new Date("2030-01-01T00:00:00Z")), randomBytes(32));
    expect(locked).toMatch(/^-----BEGIN AGE ENCRYPTED FILE-----/);
  });

  it("says it is too early before the round, without asking the network", async () => {
    const tl = drandQuicknet(noNetwork);
    const round = tl.roundAt(new Date("2030-01-01T00:00:00Z"));
    const locked = await tl.lock(round, randomBytes(32));
    await expect(tl.unlock(round, locked, new Date("2029-12-31T23:59:59Z"))).rejects.toBeInstanceOf(
      TooEarlyError,
    );
  });

  // Talks to the public drand network; run with WFI_NETWORK_TESTS=1.
  it.runIf(process.env["WFI_NETWORK_TESTS"] === "1")(
    "opens with the real beacon once the round has passed",
    async () => {
      const fetchBeacon = async (round: number) => {
        const res = await fetch(`https://api.drand.sh/${QUICKNET.hash}/public/${round}`);
        if (!res.ok) throw new Error(`drand ${res.status}`);
        return (await res.json()) as { round: number; randomness: string; signature: string };
      };
      const tl = drandQuicknet(fetchBeacon);
      const round = tl.roundAt(new Date(Date.now() - 60_000));
      const secret = randomBytes(32);
      const locked = await tl.lock(round, secret);
      expect(toHex(await tl.unlock(round, locked, new Date()))).toBe(toHex(secret));
    },
  );
});

describe("fake time-lock for tests", () => {
  it("opens only from the round's time", async () => {
    const tl = fakeTimeLock();
    const unlockAt = new Date("2030-01-01T00:00:00Z");
    const round = tl.roundAt(unlockAt);
    const secret = randomBytes(32);
    const locked = await tl.lock(round, secret);
    await expect(tl.unlock(round, locked, new Date(unlockAt.getTime() - 1))).rejects.toBeInstanceOf(
      TooEarlyError,
    );
    expect(toHex(await tl.unlock(round, locked, tl.timeOfRound(round)))).toBe(toHex(secret));
  });
});
