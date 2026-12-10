import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromUtf8 } from "./encoding";
import { openExport, parseExport } from "./export";
import { drandQuicknet, type Beacon } from "./timelock";

/**
 * A real v1 export, time-locked to drand quicknet round 34426612, with that round's
 * public beacon saved beside it. If this test fails, a change has broken files people
 * already hold: fix the change, never the fixture.
 */
const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));
const file = parseExport(read("export-v1.json"));
const secrets = read("export-v1.secrets.json") as {
  password: string;
  recoveryCode: string;
  beacon: Beacon;
};

// The saved beacon stands in for the network; its signature is still checked.
const timeLock = drandQuicknet(async (round) => {
  if (round !== secrets.beacon.round) throw new Error(`unexpected round ${round}`);
  return secrets.beacon;
});
const now = new Date(file.timeShare.opensAt);

describe("format v1 golden export", () => {
  it("opens with the vault password", async () => {
    const payload = await openExport(file, { password: secrets.password }, { timeLock, now });
    expect(payload.name).toBe("fixture.txt");
    expect(fromUtf8(payload.data)).toBe("Wait For It export format v1");
  });

  it("opens with the recovery code", async () => {
    const payload = await openExport(
      file,
      { recoveryCode: secrets.recoveryCode },
      { timeLock, now },
    );
    expect(payload.name).toBe("fixture.txt");
  });

  it("refuses a forged beacon", async () => {
    const forged = drandQuicknet(async () => ({
      ...secrets.beacon,
      signature: secrets.beacon.signature.replace(/^../, "00"),
    }));
    await expect(
      openExport(file, { password: secrets.password }, { timeLock: forged, now }),
    ).rejects.toThrow();
  });
});
