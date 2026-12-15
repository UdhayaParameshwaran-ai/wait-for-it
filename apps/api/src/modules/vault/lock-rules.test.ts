import { quicknetRounds } from "@wfi/crypto";
import { ValidationError } from "@wfi/server";
import { describe, expect, it } from "vitest";
import { checkLock } from "./lock-rules";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-03-01T12:00:00Z");
const limits = { minLockDays: 1, maxLockDays: 3650 };
const after = (days: number) => new Date(now.getTime() + days * DAY);

function input(unlockAt: Date, overrides: { round?: number; keyId?: string } = {}) {
  return {
    lock: {
      scheme: "drand-quicknet" as const,
      round: overrides.round ?? quicknetRounds.roundAt(unlockAt),
      unlockAt: unlockAt.toISOString(),
      timeShareLocked: "armored",
    },
    escrow: { keyId: overrides.keyId ?? "k1", timeShare: "AAAA" },
  };
}
const check =
  (i: ReturnType<typeof input>, l = limits) =>
  () =>
    checkLock(i, now, l, "k1");

/** The messages the person would see, one per field at fault. */
function messages(run: () => void) {
  try {
    run();
  } catch (error) {
    if (error instanceof ValidationError)
      return error.fieldErrors.map((e) => `${e.field}: ${e.message}`);
    throw error;
  }
  return [];
}

describe("checkLock", () => {
  it("accepts a date inside the range with a matching round and the current escrow key", () => {
    expect(check(input(after(30)))).not.toThrow();
  });

  it("names the field when the date is out of range", () => {
    expect(messages(check(input(after(0.5))))).toEqual([
      "lock.unlockAt: Choose a date at least 1 day(s) ahead.",
    ]);
    expect(messages(check(input(after(3651))))).toEqual([
      "lock.unlockAt: Choose a date at most 3650 days ahead.",
    ]);
  });

  it("always refuses a date that has passed, even with no minimum", () => {
    expect(
      messages(check(input(new Date(now.getTime() - 1000)), { ...limits, minLockDays: 0 })),
    ).toEqual(["lock.unlockAt: Choose a date in the future."]);
  });

  it("accepts a date picked a few minutes ago for 'one day from now'", () => {
    expect(check(input(new Date(after(1).getTime() - 5 * 60_000)))).not.toThrow();
  });

  it("refuses a round that does not belong to the date, and an escrow key we no longer use", () => {
    expect(
      messages(check(input(after(5), { round: quicknetRounds.roundAt(after(5)) + 10 }))),
    ).toEqual(["lock.round: The time-lock round does not match the date."]);
    expect(messages(check(input(after(5), { keyId: "old" })))[0]).toMatch(
      /^escrow\.keyId: .*no longer used/,
    );
  });
});
